import { catalog, HomeModel, HomeSeed, isPlacedKind } from '@my-home/shared';
import { DirectionalLight, Mesh, PerspectiveCamera, PointLight } from 'three';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { scenePieceDraws } from '../builder/drawList';
import {
  castShadowCameras,
  prefixHooks,
  SHADOW_PROXY_LAYERS,
  shadowRange,
} from '../graphics/shadowLayer';
import { furnitureDraws } from '../scene/FurnitureLayer';
import type { FurnitureView } from '../scene/FurnitureLayer';
import { furnitureMerger } from '../scene/furnitureBatches';
import {
  castingTriangles,
  isShadowProxy,
  shadowProblems,
  shadowProps,
} from '../scene/shadowProxies';
import { furniture } from './furniture';
import { box, lowPoly, roundedBox } from './parts';
import type { Part } from './types';

const model = HomeModel.parse(structuredClone(homeJson));
const seed = HomeSeed.parse(structuredClone(seedJson));

const cushions = (n: number): Part[] =>
  Array.from({ length: n }, (_, i) =>
    roundedBox([i * 0.5, 0.2, 0], [0.4, 0.4, 0.4], 0.04, '#808080', 'body'),
  );
const boxes = (n: number): Part[] =>
  Array.from({ length: n }, (_, i) => box([i * 0.5, 0.2, 0], [0.4, 0.4, 0.4], '#808080', 'body'));

const HEAVY = cushions(20);

function there<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('missing');
  return value;
}

describe('the shadow proxy rule', () => {
  it('fails a type of 6,000 casting triangles without a proxy, and names it', () => {
    expect(shadowProblems({ id: 'fixture.heavy', parts: HEAVY })).toEqual([
      'fixture.heavy casts 6000 triangles, above 2000: give its piece module a `shadow`, a low-poly copy that casts',
    ]);
  });

  it('passes the same type with a proxy of 192 triangles', () => {
    expect(shadowProblems({ id: 'fixture.heavy', parts: HEAVY, shadow: boxes(16) })).toEqual([]);
  });

  it('fails a proxy above 10 % of the triangles', () => {
    expect(shadowProblems({ id: 'fixture.heavy', parts: HEAVY, shadow: boxes(51) })).toEqual([
      "fixture.heavy's shadow has 612 triangles, above 10 % of its 6000",
    ]);
  });

  it('fails a heavy type with loose parts, and passes what casts nothing or little', () => {
    expect(
      shadowProblems({ id: 'fixture.heavy', parts: HEAVY, shadow: boxes(1), loose: true }),
    ).toHaveLength(1);
    const unlit = HEAVY.map((p) => ({ ...p, material: { castShadow: false } }));
    expect(shadowProblems({ id: 'fixture.unlit', parts: unlit })).toEqual([]);
    expect(shadowProblems({ id: 'fixture.light', parts: cushions(6) })).toEqual([]);
  });

  it('makes a low-poly copy of rounded boxes, cylinders and lathes, and leaves out what casts nothing', () => {
    const copy = lowPoly([
      ...cushions(1),
      { ...box([0, 0, 0], [1, 1, 1], '#000', 'body'), material: { castShadow: false } },
      {
        shape: 'cylinder',
        center: [0, 0.5, 0],
        size: [0.1, 1, 0.1],
        rotationY: 0,
        color: '#000',
        role: 'post',
      },
    ]);
    expect(copy.map((p) => p.shape)).toEqual(['box', 'extrude']);
    expect(there(copy[1]).rotationX).toBeCloseTo(Math.PI / 2);
    expect(there(copy[1]).size).toEqual([0.1, 0.1, 1]);
  });
});

describe('the catalogue and the home keep the rule', () => {
  it('every placed type at its defaults', () => {
    const types = catalog.types.filter(isPlacedKind);
    expect(types.length).toBeGreaterThan(50);
    const problems = types.flatMap((type) => {
      const resolved = there(furniture.resolve(type.id));
      return shadowProblems({
        id: type.id,
        parts: resolved.parts,
        shadow: resolved.shadow,
        loose: resolved.loose !== undefined,
      });
    });
    expect(problems).toEqual([]);
  });

  it('every placement of the home, and casts by a proxy where the rule says', () => {
    let proxied = 0;
    const problems = seed.placements.flatMap((placement) => {
      const resolved = furniture.resolve(placement.typeId, placement.params);
      if (!resolved) return [];
      const draw = there(
        furnitureDraws([view(placement.id, resolved.parts, resolved.shadow)], merger).draws[0],
      );
      if (draw.fixed.some(isShadowProxy)) proxied++;
      return shadowProblems({
        id: placement.id,
        parts: resolved.parts,
        shadow: resolved.shadow,
        loose: resolved.loose !== undefined,
      });
    });
    expect(problems).toEqual([]);
    expect(proxied).toBeGreaterThanOrEqual(12);
  });

  it('every door, window and structure of the house, which have no proxy, stays under the limit', () => {
    const problems = scenePieceDraws(buildHome(model)).flatMap((piece) =>
      shadowProblems({ id: piece.id, parts: piece.parts }),
    );
    expect(problems).toEqual([]);
  });
});

const merger = furnitureMerger();

const view = (id: string, parts: Part[], shadow?: Part[]): FurnitureView => ({
  id,
  position: [0, 0, 0],
  rotationY: 0,
  size: { width: 1, depth: 1, height: 1 },
  parts,
  ...(shadow && { shadow }),
  selected: false,
  colliding: false,
});

describe('a proxy in the draw lists', () => {
  const heavy = view('heavy', HEAVY, lowPoly(HEAVY));

  it('is in the shadow pass and not in the view, and the real parts cast nothing', () => {
    const draw = there(furnitureDraws([heavy], merger).draws[0]);
    const proxies = draw.fixed.filter(isShadowProxy);
    const own = draw.fixed.filter((b) => !isShadowProxy(b));
    expect(proxies).toHaveLength(1);
    expect(there(proxies[0]).castShadow).toBe(true);
    expect(there(proxies[0]).receiveShadow).toBe(true);
    expect(there(proxies[0]).triangles).toBe(240);
    expect(shadowProps(there(proxies[0])).layers).toBe(SHADOW_PROXY_LAYERS);
    expect(castingTriangles(own)).toBe(0);
    expect(own.every((b) => !shadowProps(b).castShadow && !('layers' in shadowProps(b)))).toBe(
      true,
    );
    expect(own.reduce((n, b) => n + b.triangles, 0)).toBe(6000);
    expect(draw.moving).toEqual([]);
  });

  it('merges with the other pieces into one proxy mesh, and keeps their meshes in the view', () => {
    const one = furnitureDraws([heavy], furnitureMerger()).merged;
    const two = furnitureDraws([heavy, { ...heavy, id: 'heavy-2' }], furnitureMerger()).merged;
    expect(two.map((b) => b.key)).toEqual(one.map((b) => b.key));
    expect(two.filter(isShadowProxy)).toHaveLength(1);
    expect(castingTriangles(two)).toBe(480);
    expect(shadowProps(there(two.find((b) => !isShadowProxy(b)))).castShadow).toBe(false);
  });

  it('shares a mesh with a piece that casts by itself, which draws first and alone into the shadow', () => {
    const light = view('light', cushions(2));
    const alone = furnitureDraws([light], furnitureMerger()).merged;
    const both = furnitureDraws([heavy, light], furnitureMerger()).merged;
    const shared = there(both.find((b) => !isShadowProxy(b)));
    expect(both.filter((b) => !isShadowProxy(b))).toHaveLength(alone.length);
    expect(shared.triangles).toBe(6600);
    expect(shared.shadowCount).toBe(600 * 3);
    expect(castingTriangles([shared])).toBe(600);
    const index = there(shared.geometry.getIndex()).array;
    const own = there(there(alone[0]).geometry.getIndex()).array;
    expect([...index.slice(0, own.length)]).toEqual([...own]);
    expect(shadowProps(shared).castShadow).toBe(true);
    expect(shared.geometry.userData).toEqual({ shadowCount: 1800 });
  });

  it('draws only the casting prefix while the shadow is drawn, and all of it after', () => {
    const light = view('light', cushions(2));
    const shared = there(
      furnitureDraws([heavy, light], furnitureMerger()).merged.find((b) => !isShadowProxy(b)),
    );
    expect(shadowProps(shared)).toMatchObject(prefixHooks);
    shadowRange(shared.geometry, true);
    expect(shared.geometry.drawRange).toEqual({ start: 0, count: 1800 });
    shadowRange(shared.geometry, false);
    expect(shared.geometry.drawRange).toEqual({ start: 0, count: Infinity });
    const plain = there(furnitureDraws([light], furnitureMerger()).merged[0]);
    shadowRange(plain.geometry, true);
    expect(plain.geometry.drawRange.count).toBe(Infinity);
  });

  it('casts by its own parts while it is under the limit', () => {
    const light = cushions(6);
    const draw = there(furnitureDraws([view('light', light, lowPoly(light))], merger).draws[0]);
    expect(draw.fixed.some(isShadowProxy)).toBe(false);
    expect(castingTriangles(draw.fixed)).toBe(1800);
  });

  it("lies on a layer the view's camera skips and every shadow camera draws", () => {
    const proxy = new Mesh();
    proxy.layers.mask = SHADOW_PROXY_LAYERS.mask;
    const plain = new Mesh();
    const camera = new PerspectiveCamera();
    expect(proxy.layers.test(camera.layers)).toBe(false);
    for (const light of [new DirectionalLight(), new PointLight()]) {
      const layers = light.shadow.camera.layers;
      expect(layers.mask & ~1).toBe(0);
      castShadowCameras(light);
      expect(layers.mask & ~1).not.toBe(0);
      expect(proxy.layers.test(layers)).toBe(true);
      expect(plain.layers.test(layers)).toBe(true);
    }
  });
});
