import { finishes, HomeModel, withoutFinishes } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import { buildHome } from '../builder/buildHome';
import { batchKey, shellItems, type DrawItem } from '../builder/drawList';
import { batches, finishHasTexture, shapeGeometry } from './batches';

const TILE = finishes.get('tile.light-60')!;
const TILES_PER_REPEAT = 4;

const model = () => withoutFinishes(HomeModel.parse(structuredClone(realHomeJson)));
const chosen = (finish: string, rest: Record<string, unknown> = {}) => ({
  finish,
  source: 'mock' as const,
  ...rest,
});

function tiled() {
  const m = model();
  m.rooms.find((r) => r.id === 'souterrain-kitchen')!.finishes = {
    floor: chosen('tile.light-60'),
    walls: chosen('tile.light-60'),
  };
  return buildHome(m);
}

function drawn(item: DrawItem) {
  const [batch] = batches([item]);
  const position = batch!.geometry.getAttribute('position');
  const uv = batch!.geometry.getAttribute('uv');
  return Array.from({ length: position.count }, (_, i) => ({
    p: [position.getX(i), position.getY(i), position.getZ(i)] as const,
    uv: [uv.getX(i), uv.getY(i)] as const,
  }));
}

const span = (values: number[]) => Math.max(...values) - Math.min(...values);

describe('a tile of 60 cm measures 60 cm', () => {
  const scene = tiled();
  const items = shellItems(scene);

  it('one repeat covers 2.4 m: four tiles of 60 cm', () => {
    expect(TILE.tileSize! / TILES_PER_REPEAT).toBeCloseTo(0.6, 12);
  });

  it('on a floor: a metre of floor is a metre of texture, along both plan axes', () => {
    const floor = items.find((i) => i.id === 'souterrain-kitchen:floor')!;
    const vertices = drawn(floor);
    for (const { p, uv } of vertices) {
      expect(uv[0]).toBeCloseTo(p[0], 5);
      expect(uv[1]).toBeCloseTo(p[2], 5);
    }
    const width = span(vertices.map((v) => v.p[0]));
    const tilesAcross = (span(vertices.map((v) => v.uv[0])) / TILE.tileSize!) * TILES_PER_REPEAT;
    expect(width / tilesAcross).toBeCloseTo(0.6, 9);
    expect(width).toBeGreaterThan(2);
  });

  it('on a wall: along the wall and up, from the wall’s start at its floor', () => {
    const wall = scene.wallFaces.find(
      (f) => f.roomId === 'souterrain-kitchen' && f.wallId === 'souterrain-wall-bath-room-kitchen',
    )!;
    const face = items.find((i) => i.id === wall.id)!;
    expect(face.finish).toBe('tile.light-60');
    const vertices = drawn(face);
    expect(vertices).toHaveLength(4);
    const [ox, oy, oz] = wall.uv.origin;
    const along = (p: readonly [number, number, number]) =>
      (p[0] - ox) * wall.uv.u[0] + (p[2] - oz) * wall.uv.u[2];
    for (const { p, uv } of vertices) {
      expect(uv[0]).toBeCloseTo(along(p), 5);
      expect(uv[1]).toBeCloseTo(p[1] - oy, 5);
    }
    const height = span(vertices.map((v) => v.p[1]));
    const length = span(vertices.map((v) => along(v.p)));
    expect(length).toBeCloseTo(3.205, 5);
    expect(span(vertices.map((v) => v.uv[1]))).toBeCloseTo(height, 5);
    expect(span(vertices.map((v) => v.uv[0]))).toBeCloseTo(length, 5);
    const tilesUp = (span(vertices.map((v) => v.uv[1])) / TILE.tileSize!) * TILES_PER_REPEAT;
    expect(height / tilesUp).toBeCloseTo(0.6, 6);
  });

  it('both faces of a wall count from the same start, so they line up', () => {
    const frames = items
      .filter(
        (i) => i.id.startsWith('souterrain-wall-bath-room-kitchen/') && i.shape.kind === 'polygon',
      )
      .map((i) => i.uv);
    expect(frames.length).toBeGreaterThanOrEqual(3);
    expect(new Set(frames.map((f) => JSON.stringify(f))).size).toBe(1);
  });
});

describe('texture coordinates', () => {
  const scene = buildHome(model());
  const items = shellItems(scene);

  it('are written for the batches of textured finishes only', () => {
    const merged = batches(items);
    expect(merged.some((b) => finishHasTexture(b.finish))).toBe(true);
    for (const batch of merged) {
      expect(batch.geometry.hasAttribute('uv'), batch.key).toBe(finishHasTexture(batch.finish));
      if (!batch.geometry.hasAttribute('uv')) continue;
      expect(batch.geometry.getAttribute('uv').count).toBe(
        batch.geometry.getAttribute('position').count,
      );
    }
    expect(finishHasTexture('paint.plain')).toBe(false);
    expect(finishHasTexture('part')).toBe(false);
  });

  it('lie on the plan for the ground, from the plan origin, so neighbours line up', () => {
    const lawns = items.filter((i) => i.finish === 'grass.lawn' && i.shape.kind === 'surface');
    expect(lawns.length).toBeGreaterThan(1);
    for (const lawn of lawns) {
      for (const { p, uv } of drawn(lawn)) {
        expect(uv[0]).toBeCloseTo(p[0], 5);
        expect(uv[1]).toBeCloseTo(p[2], 5);
      }
    }
  });

  it('run along the eave and up the slope of a roof plane, at true length', () => {
    for (const plane of scene.roofPlanes) {
      const item = items.find((i) => i.id === plane.id)!;
      expect(item.uv).toEqual(plane.uv);
      const { u, v } = plane.uv;
      expect(Math.hypot(...u)).toBeCloseTo(1, 9);
      expect(Math.hypot(...v)).toBeCloseTo(1, 9);
      expect(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]).toBeCloseTo(0, 9);
      expect(v[1]).toBeGreaterThan(0.1);
      expect(v[1]).toBeLessThan(0.99);
      const vertices = drawn(item);
      const [a, b] = [plane.outline[2]!, plane.outline[3]!];
      const slope = Math.hypot(a[0] - b[0], a[1] - b[1]);
      expect(Math.max(...vertices.map((x) => x.uv[1]))).toBeCloseTo(slope, 5);
      expect(Math.max(...vertices.map((x) => x.uv[0]))).toBeCloseTo(plane.depth, 5);
      expect(vertices.some((x) => Math.abs(x.uv[0]) < 1e-5 && Math.abs(x.uv[1]) < 1e-5)).toBe(true);
    }
  });

  it('do not smear on the faces of a wall that are at right angles to its frame', () => {
    const window = scene.wallFaces.filter(
      (f) =>
        f.openingId === 'window-souterrain-kitchen-north' && f.finish.finish === 'render.facade',
    );
    expect(window).toHaveLength(4);
    for (const face of window) {
      const vertices = drawn(items.find((i) => i.id === face.id)!);
      const size = (axis: 0 | 1 | 2) => span(face.outline.map((p) => p[axis]));
      const [length, height, depth] = [size(0), size(1), size(2)];
      if (length === 0) {
        expect(span(vertices.map((x) => x.uv[0]))).toBeCloseTo(depth, 5);
        expect(span(vertices.map((x) => x.uv[1]))).toBeCloseTo(height, 5);
      } else {
        expect(height).toBe(0);
        expect(span(vertices.map((x) => x.uv[0]))).toBeCloseTo(length, 5);
        expect(span(vertices.map((x) => x.uv[1]))).toBeCloseTo(depth, 5);
      }
    }
  });

  it('do not smear on the edges of a roof plane', () => {
    for (const plane of scene.roofPlanes) {
      const vertices = drawn(items.find((i) => i.id === plane.id)!);
      const { u, v } = plane.uv;
      const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      for (let i = 0; i < vertices.length; i += 3) {
        const [a, b, c] = [vertices[i]!, vertices[i + 1]!, vertices[i + 2]!];
        const e1 = [b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]];
        const e2 = [c.p[0] - a.p[0], c.p[1] - a.p[1], c.p[2] - a.p[2]];
        const cross = [
          e1[1]! * e2[2]! - e1[2]! * e2[1]!,
          e1[2]! * e2[0]! - e1[0]! * e2[2]!,
          e1[0]! * e2[1]! - e1[1]! * e2[0]!,
        ];
        const area = Math.hypot(...cross) / 2;
        const uvArea =
          Math.abs(
            (b.uv[0] - a.uv[0]) * (c.uv[1] - a.uv[1]) - (c.uv[0] - a.uv[0]) * (b.uv[1] - a.uv[1]),
          ) / 2;
        expect(uvArea / area, `triangle ${i / 3}`).toBeGreaterThan(0.5);
        expect(uvArea / area, `triangle ${i / 3}`).toBeLessThan(1.0001);
      }
      expect(Math.hypot(...w)).toBeCloseTo(1, 9);
    }
  });

  it('are a box projection in the item’s own frame for a box without a frame', () => {
    const tread = items.find((i) => i.finish === 'tile.oak-look' && i.shape.kind === 'box')!;
    expect(tread.uv).toBeUndefined();
    const size = (tread.shape as { size: [number, number, number] }).size;
    const us = drawn(tread).map((x) => x.uv[0]);
    const vs = drawn(tread).map((x) => x.uv[1]);
    const half = Math.max(...size) / 2;
    expect(Math.max(...us.map(Math.abs), ...vs.map(Math.abs))).toBeCloseTo(half, 5);
  });
});

describe('the faces of a wall', () => {
  const scene = buildHome(model());
  const items = shellItems(scene);

  it('a long face is flat and looks along the wall’s local z', () => {
    const faces = scene.wallFaces.filter((f) => f.part === 'front' || f.part === 'back');
    for (const face of faces.slice(0, 40)) {
      const g = shapeGeometry(items.find((i) => i.id === face.id)!.shape);
      const normal = g.getAttribute('normal');
      const want = face.part === 'front' ? 1 : -1;
      for (let i = 0; i < normal.count; i++) expect(normal.getZ(i)).toBe(want);
    }
  });

  it('faces of one finish on one level share a batch, whatever room they border', () => {
    const ids = new Set(scene.wallFaces.filter((f) => f.part !== 'top').map((f) => f.id));
    const faces = items.filter((i) => ids.has(i.id) && i.finish === 'paint.plain');
    const keys = new Set(faces.map(batchKey));
    const levelOf = new Map(scene.wallFaces.map((f) => [f.id, f.levelId]));
    const levels = new Set(faces.map((f) => levelOf.get(f.id)));
    expect(faces.length).toBeGreaterThan(50);
    expect(levels.size).toBe(3);
    expect(keys.size).toBeLessThanOrEqual(levels.size);
  });

  it("a shared room's faces share one batch, whichever apartment's wall they stand on", () => {
    const hall = scene.wallFaces.filter(
      (f) => f.part !== 'top' && f.roomId === 'ground-floor-stairwell',
    );
    const ids = new Set(hall.map((f) => f.id));
    const faces = items.filter((i) => ids.has(i.id));
    expect(new Set(hall.map((f) => f.wallId)).size).toBeGreaterThan(2);
    expect(new Set(faces.map(batchKey)).size).toBe(1);
    const threshold = items.find((i) => i.id === 'door-ground-floor-reception-stairwell/threshold');
    expect(threshold?.group).toMatchObject({ apartmentId: 'apt-ground-floor' });
  });
});
