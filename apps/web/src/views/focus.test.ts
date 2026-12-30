import { HomeModel } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import mockHomeJson from '../../../../packages/shared/test-fixtures/mock-home.json';
import { buildHome } from '../builder/buildHome';
import { partItems, shellItems } from '../builder/drawList';
import { sheet } from '../catalog/parts';
import type { Part } from '../catalog/types';
import { batches, shapeGeometry } from '../scene/batches';
import { cutawayFocus, clipBox, clipParts, FOCUS_CUT, FOCUS_HEIGHT, focusWallTops } from './focus';

const model = HomeModel.parse(structuredClone(realHomeJson));
const home = buildHome(model);
const mockModel = HomeModel.parse(structuredClone(mockHomeJson));
const mock = buildHome(mockModel);
const LEVEL = 'souterrain';
const base = home.levels.find((l) => l.id === LEVEL)!.elevation;

const box = (center: Part['center'], size: Part['size'], rest: Partial<Part> = {}): Part =>
  ({
    shape: 'box',
    center,
    size,
    rotationY: 0,
    color: '#ffffff',
    role: 'frame',
    ...rest,
  }) as Part;

function topOfParts(parts: readonly Part[]): number {
  let top = -Infinity;
  for (const item of partItems(parts, 'p', { kind: 'placement', id: 'p' })) {
    const g = shapeGeometry(item.shape);
    const e = item.matrix;
    const position = g.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      top = Math.max(top, e[1]! * x + e[5]! * y + e[9]! * z + e[13]!);
    }
    g.dispose();
  }
  return top;
}

describe('the wall heights of the apartment focus', () => {
  it('lowers the walls that face the camera, keeps the rear ones, and the partitions between', () => {
    const tops = focusWallTops(model, LEVEL);
    const heights = Object.fromEntries(tops);
    expect(heights).toMatchObject({
      'souterrain-wall-south-west': FOCUS_HEIGHT.front,
      'souterrain-wall-recess': FOCUS_HEIGHT.front,
      'souterrain-wall-recess-return': FOCUS_HEIGHT.front,
      'souterrain-wall-east': FOCUS_HEIGHT.front,
      'souterrain-wall-north': 2.6,
      'souterrain-wall-west': 2.6,
      'souterrain-wall-corridor-living-room': FOCUS_HEIGHT.inner,
      'souterrain-pillar-living-room-chimney': FOCUS_HEIGHT.inner,
    });
    const walls = model.walls.filter((w) => w.levelId === LEVEL);
    expect(tops.size).toBe(walls.length + 1);
    for (const w of walls.filter((x) => x.kind === 'interior'))
      expect(tops.get(w.id), w.id).toBe(FOCUS_HEIGHT.inner);
    expect(focusWallTops(model, 'ground-floor').has('souterrain-wall-east')).toBe(false);
  });

  it.each([
    ['home', model, home],
    ['mock-home', mockModel, mock],
  ])('in %s every wall of the level ends at its height, under a pale cut face', (_n, m, scene) => {
    const level = scene.levels.reduce((a, b) => (a.index < b.index ? a : b));
    const tops = focusWallTops(m, level.id);
    const focus = cutawayFocus(m, undefined, scene, level.id).scene;
    const faces = focus.wallFaces.filter((f) => f.levelId === level.id);
    expect(faces.length).toBeGreaterThan(0);
    for (const f of faces) {
      const limit = tops.get(f.wallId)!;
      for (const [, y] of [...f.outline, ...f.holes.flat()])
        expect(y, f.id).toBeLessThanOrEqual(limit + 1e-9);
      if (f.part === 'top') {
        expect(f.finish, f.id).toEqual(FOCUS_CUT);
        expect(f.outline[0]![1], f.id).toBeCloseTo(limit);
      }
    }
    for (const wallId of m.walls.map((w) => String(w.id)).filter((id) => tops.has(id))) {
      const own = faces.filter((f) => f.wallId === wallId);
      expect(
        own.some((f) => f.part === 'top'),
        wallId,
      ).toBe(true);
      expect(
        own.filter((f) => f.part === 'end'),
        wallId,
      ).toHaveLength(2);
    }
    expect(focus.wallFaces.filter((f) => f.levelId !== level.id)).toEqual(
      scene.wallFaces.filter((f) => f.levelId !== level.id),
    );
  });

  it('changes nothing of the surveyed scene or the model', () => {
    const before = JSON.stringify([model, home]);
    const focus = cutawayFocus(model, undefined, home, LEVEL).scene;
    expect(JSON.stringify([model, home])).toBe(before);
    for (const key of ['levels', 'roomFloors', 'slabs', 'stairs', 'skirting', 'bounds'] as const)
      expect(focus[key]).toBe(home[key]);
    expect(focus.fences).toEqual([]);
    expect(focus.outbuildings).toEqual([]);
  });

  it('draws: the cut faces batch with the pale finish and nothing is dark', () => {
    const focus = cutawayFocus(model, undefined, home, LEVEL).scene;
    const cuts = batches(
      shellItems(focus).filter((i) => i.group.kind === 'cut' && i.group.levelId === LEVEL),
    );
    expect(cuts.length).toBeGreaterThan(0);
    for (const b of cuts) {
      expect(b.finish).toBe(FOCUS_CUT.finish);
      b.geometry.dispose();
    }
  });
});

describe('the wall heights for another camera side', () => {
  it('lowers the outer walls that face that side, and the opposite side lowers the others', () => {
    const outer = model.walls.filter((w) => w.levelId === LEVEL && w.kind === 'exterior');
    const lowered = (side: [number, number]) =>
      new Set(
        outer
          .filter((w) => focusWallTops(model, LEVEL, side).get(w.id)! < w.height.value)
          .map((w) => w.id),
      );
    const front = lowered([Math.SQRT1_2, Math.SQRT1_2]);
    const back = lowered([-Math.SQRT1_2, -Math.SQRT1_2]);
    expect(front).toEqual(
      new Set(
        outer
          .filter((w) => focusWallTops(model, LEVEL).get(w.id)! < w.height.value)
          .map((w) => w.id),
      ),
    );
    expect(front.size).toBeGreaterThan(0);
    expect(back.size).toBeGreaterThan(0);
    expect([...front].filter((id) => back.has(id))).toEqual([]);
    const along = lowered([1, 0]);
    expect(along.size).toBeGreaterThan(0);
    expect(along.size).toBeLessThan(front.size + back.size);
  });

  it("cuts the scene for that side, and the default is the cutaway's own", () => {
    const own = cutawayFocus(model, undefined, home, LEVEL).scene;
    const same = cutawayFocus(model, undefined, home, LEVEL, [Math.SQRT1_2, Math.SQRT1_2]).scene;
    const other = cutawayFocus(model, undefined, home, LEVEL, [-Math.SQRT1_2, -Math.SQRT1_2]).scene;
    const tops = (scene: typeof own) =>
      scene.walls
        .filter((w) => w.levelId === LEVEL)
        .map((w) => `${w.wallId}:${w.size[1].toFixed(2)}`);
    expect(tops(same)).toEqual(tops(own));
    expect(tops(other)).not.toEqual(tops(own));
  });
});

describe('windows and doors at the cut', () => {
  it('a part ends at the cut: shortened from below, dropped above, whole under it', () => {
    const jamb = box([0, 0, 0], [0.1, 2, 0.1]);
    const head = box([0.5, 0.95, 0], [1, 0.1, 0.1]);
    const sill = box([0.5, -0.95, 0], [1, 0.1, 0.2]);
    const clipped = clipParts([jamb, head, sill], 0.2);
    expect(clipped).toHaveLength(2);
    expect(clipped[0]).toMatchObject({ size: [0.1, 1.2, 0.1] });
    expect(clipped[0]!.center[1]).toBeCloseTo(-0.4);
    expect(clipped[1]).toBe(sill);
    expect(clipParts([jamb], 1)).toEqual([jamb]);
    expect(clipParts([jamb], -0.99)).toEqual([]);
  });

  it('a profile is cut along the line, a turned or tilted part goes by its middle', () => {
    const profile: Part = {
      ...box([0, 1, 0], [1, 1, 0.1]),
      shape: 'extrude',
      profile: [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ],
    };
    const [cut] = clipParts([profile], 1.25);
    expect(cut).toMatchObject({
      profile: [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.25],
        [-0.5, 0.25],
      ],
    });
    const knob: Part = { ...box([0, 1, 0], [0.1, 0.1, 0.1]), shape: 'lathe', profile: [] };
    expect(clipParts([knob], 1.01)).toEqual([knob]);
    expect(clipParts([knob], 0.99)).toEqual([]);
    const tilted = box([0, 1, 0], [0.1, 0.6, 0.1], { rotationX: 0.4 });
    expect(clipParts([tilted], 0.99)).toEqual([]);
  });

  it('a sheet keeps its rows under the line and ends on it, its UVs cut with it', () => {
    const cloth = sheet(
      [2, 1, 0].map((y) => [[0, y, 0] as const, [1, y, 0.2] as const].map((p) => [...p])),
      [2, 1, 0].map((v) => [[0, v] as const, [1, v] as const].map((p) => [...p])),
      '#979b8c',
      'curtain',
    ) as Extract<Part, { shape: 'sheet' }>;
    expect(clipParts([cloth], 3)).toEqual([cloth]);
    expect(clipParts([cloth], -0.5)).toEqual([]);
    const [cut] = clipParts([cloth], 1.5) as [Extract<Part, { shape: 'sheet' }>];
    const world = cut.points.map(([x, y, z]) => [
      x + cut.center[0],
      y + cut.center[1],
      z + cut.center[2],
    ]);
    expect(world.map((p) => p[1])).toEqual([1.5, 1.5, 1, 1, 0, 0]);
    expect(cut.uvs.map((uv) => uv[1])).toEqual([1.5, 1.5, 1, 1, 0, 0]);
  });

  it('a box of the shell ends at the cut too', () => {
    const jamb = {
      id: 'j',
      center: [1, 1, 2] as Part['center'],
      size: [0.1, 2, 0.2] as Part['size'],
      rotationY: 0.3,
    };
    expect(clipBox(jamb, 3)).toEqual([jamb]);
    expect(clipBox(jamb, 0)).toEqual([]);
    expect(clipBox(jamb, 1.2)).toEqual([{ ...jamb, center: [1, 0.6, 2], size: [0.1, 1.2, 0.2] }]);
  });

  it('in the home no window, door or lining stands above its wall', () => {
    const tops = focusWallTops(model, LEVEL);
    const focus = cutawayFocus(model, undefined, home, LEVEL).scene;
    const openings = focus.openings.filter((o) => o.levelId === LEVEL);
    expect(openings.length).toBeGreaterThan(0);
    expect(openings.length).toBeLessThan(home.openings.filter((o) => o.levelId === LEVEL).length);
    for (const o of openings) {
      expect(o.parts.length, o.id).toBeGreaterThan(0);
      const upright = o.parts.filter((p) => !p.rotationX && p.shape !== 'lathe');
      expect(o.center[1] + topOfParts(upright), o.id).toBeLessThanOrEqual(
        base + tops.get(o.wallId)! + 1e-6,
      );
    }
    for (const d of focus.doorReveals.filter((r) => r.levelId === LEVEL))
      for (const p of d.parts)
        expect(p.center[1] + p.size[1] / 2, p.id).toBeLessThanOrEqual(
          base + tops.get(d.wallId)! + 1e-9,
        );
    const kept = home.openings.filter((o) => focus.openings.includes(o));
    expect(kept.some((o) => o.levelId === LEVEL)).toBe(true);
    expect(focus.openings.filter((o) => o.levelId !== LEVEL)).toEqual(
      home.openings.filter((o) => o.levelId !== LEVEL),
    );
  });
});

describe('the furniture of the apartment focus', () => {
  const { shows } = cutawayFocus(model, undefined, home, LEVEL);
  const size = { width: 0.6, depth: 0.4 };
  const inside = (x: number, z: number, up = 0) => [x, base + up, z] as [number, number, number];

  it('shows what stands in the apartment and hides what is outside it or under the ceiling', () => {
    expect(shows({ position: inside(4, -3), size })).toBe(true);
    expect(shows({ position: inside(4, -3, 1.4), size })).toBe(true);
    expect(shows({ position: inside(16, -3), size })).toBe(false);
    expect(shows({ position: inside(4, 3), size })).toBe(false);
    expect(shows({ position: [4, 0.5, -3], size })).toBe(false);
    expect(shows({ position: inside(4, -3, 2.3), size, mounting: 'ceiling' })).toBe(false);
  });

  it('keeps what hangs on a wall only where the wall still stands behind it', () => {
    const onRear = (up: number) => ({
      position: inside(6, -10.3, up),
      size,
      mounting: 'wall' as const,
    });
    const onFront = (up: number) => ({
      position: inside(3, -0.65, up),
      size,
      mounting: 'wall' as const,
    });
    expect(shows(onRear(1.4))).toBe(true);
    expect(shows(onFront(1.4))).toBe(false);
    expect(shows(onFront(0.1))).toBe(true);
    expect(shows({ position: inside(4.4, -3, 1.4), size, mounting: 'wall' })).toBe(false);
  });
});

describe('the focus on every level', () => {
  it.each(home.levels.map((l) => l.id))(
    'on %s the walls facing the camera are lowered and those behind keep their height',
    (levelId) => {
      const tops = focusWallTops(model, levelId);
      const walls = model.walls.filter((w) => w.levelId === levelId && tops.has(w.id));
      expect(walls.length).toBeGreaterThan(0);
      const lowered = walls.filter((w) => (tops.get(w.id) ?? Infinity) < w.height.value);
      const kept = walls.filter((w) => tops.get(w.id) === w.height.value);
      expect(lowered.some((w) => tops.get(w.id) === FOCUS_HEIGHT.front)).toBe(true);
      expect(kept.some((w) => w.kind === 'exterior')).toBe(true);
      const shown = cutawayFocus(model, undefined, home, levelId).scene;
      expect(shown.fences).toEqual([]);
      expect(shown.outbuildings).toEqual([]);
    },
  );
});
