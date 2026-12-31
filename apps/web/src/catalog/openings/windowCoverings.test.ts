import { catalog, customTextureKey, defaultParams, type ParamValues } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { boundsOf } from '../../test/pieces/extent';
import type { Vec3 } from '../../geom/types';
import type { Part, PieceContext } from '../types';
import { windowParts } from './window';
import { CURTAIN_TRANSMITTANCE } from './curtainBacklight';
import { eyeletWave } from './windowCoverings';

const ID = 'window.tilt-turn';
const need = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('missing');
  return value;
};
const PIER = 0.2;
const WIDTH = 0.88;
const hole = (pier: NonNullable<PieceContext['pier']>): PieceContext => ({
  width: WIDTH,
  height: 0.78,
  wallDepth: 0.48,
  sill: 1.25,
  outside: 1,
  headroom: 0,
  ceilingStep: { reach: 0.3, headroom: 0.12 },
  pier,
});
const WEST = hole({ after: PIER / 2, rodAfter: true });
const EAST = hole({ before: PIER / 2, rodBefore: true });
const EAST_AT = WIDTH + PIER;

const values = (over: ParamValues) => ({
  ...defaultParams(need(catalog.get(ID))),
  curtainFabric: 1.4,
  curtainRodReach: 0.3,
  ...over,
});
const curtain = (side: 'left' | 'right', closed: number, at: PieceContext) =>
  windowParts(ID, values({ curtain: side, curtainClosed: closed }), at).filter(
    (p) => p.role === 'curtain',
  );
const pair = (closed: number) => ({
  west: curtain('right', closed, WEST),
  east: curtain('left', closed, EAST),
});
type Sheet = Extract<Part, { shape: 'sheet' }>;
const sheets = (parts: Part[]) => parts.filter((p): p is Sheet => p.shape === 'sheet');
const rowOf = (p: Sheet, r: number): Vec3[] =>
  p.points
    .slice(r * p.columns, (r + 1) * p.columns)
    .map(([x, y, z]) => [x + p.center[0], y + p.center[1], z + p.center[2]]);
const planLength = (row: Vec3[]) =>
  row.slice(1).reduce((n, p, i) => {
    const q = need(row[i]);
    return n + Math.hypot(p[0] - q[0], p[2] - q[2]);
  }, 0);
const xs = (p: Part) => boundsOf(p)[0];
const shifted = ([low, high]: readonly [number, number], by: number) => [low + by, high + by];
const firstSheet = (parts: Part[]) => need(sheets(parts)[0]);

describe('the living room curtains', () => {
  it.each([0, 0.5, 1])('keeps the fabric width at curtainClosed %f', (closed) => {
    for (const parts of Object.values(pair(closed))) {
      expect(planLength(rowOf(firstSheet(parts), 0))).toBeCloseTo(1.4, 3);
    }
  });

  it('stacks each panel at its outer end when open, and meets over the pier when closed', () => {
    const open = pair(0);
    const west = firstSheet(open.west);
    const east = firstSheet(open.east);
    expect(xs(west)[1] - xs(west)[0]).toBeCloseTo(0.3 * 1.4, 9);
    expect(xs(west)[0]).toBeCloseTo(-WIDTH / 2 - 0.3, 9);
    expect(xs(east)[1]).toBeCloseTo(WIDTH / 2 + 0.3, 9);
    const closed = pair(1);
    const meetWest = xs(firstSheet(closed.west))[1];
    const meetEast = xs(firstSheet(closed.east))[0] + EAST_AT;
    const pier = WIDTH / 2 + PIER / 2;
    expect(meetWest).toBeCloseTo(pier - 0.01, 9);
    expect(meetEast).toBeCloseTo(pier + 0.01, 9);
  });

  it('draws one rod across the pair: the two halves meet at the pier, one bracket over it', () => {
    const { west, east } = pair(0);
    const rods = (parts: Part[]) =>
      parts.filter((p) => p.shape === 'cylinder').sort((a, b) => b.size[1] - a.size[1]);
    const [westRod, ...westCaps] = rods(west);
    const [eastRod, ...eastCaps] = rods(east);
    if (!westRod || !eastRod) throw new Error('no rod');
    const pier = WIDTH / 2 + PIER / 2;
    expect(xs(westRod)[1]).toBeCloseTo(pier, 9);
    expect(shifted(xs(eastRod), EAST_AT)[0]).toBeCloseTo(pier, 9);
    expect(westRod.center[1]).toBeCloseTo(eastRod.center[1], 9);
    expect(westRod.center[2]).toBeCloseTo(eastRod.center[2], 9);
    expect([...westCaps, ...eastCaps]).toHaveLength(2);
    const brackets = [
      ...west.filter((p) => p.shape === 'box').map((p) => p.center[0]),
      ...east.filter((p) => p.shape === 'box').map((p) => p.center[0] + EAST_AT),
    ];
    const places = [...new Set(brackets.map((x) => x.toFixed(6)))].map(Number);
    expect(places).toHaveLength(3);
    expect(places.filter((x) => Math.abs(x - pier) < 0.05)).toEqual([expect.closeTo(pier, 9)]);
  });

  it('caps and holds a rod end short of a far neighbour or beside one without a curtain', () => {
    const at = (pier: NonNullable<PieceContext['pier']>) =>
      windowParts(ID, values({ curtain: 'left', curtainRodReach: 0.25 }), hole(pier)).filter(
        (p) => p.role === 'curtain',
      );
    const far = at({ before: 0.3 });
    expect(far.filter((p) => p.shape === 'cylinder')).toHaveLength(3);
    expect(far.filter((p) => p.shape === 'box').map((p) => p.center[0])).toEqual([
      expect.closeTo(-WIDTH / 2 - 0.25 + 0.05, 9),
      expect.closeTo(WIDTH / 2 + 0.25 - 0.05, 9),
    ]);
    const near = at({ before: 0.1, rodBefore: true });
    expect(near.filter((p) => p.shape === 'cylinder')).toHaveLength(2);
    expect(near.filter((p) => p.shape === 'box').map((p) => p.center[0])[0]).toBeCloseTo(
      -WIDTH / 2 - 0.1,
      9,
    );
    const bare = at({ before: 0.1 });
    expect(bare.filter((p) => p.shape === 'cylinder')).toHaveLength(3);
    expect(bare.filter((p) => p.shape === 'box').map((p) => p.center[0])[0]).toBeCloseTo(
      -WIDTH / 2 - 0.1 + 0.05,
      9,
    );
  });

  it('lays the UVs in metres of flat fabric along the cloth and up from the hem', () => {
    for (const closed of [0, 1]) {
      const front = firstSheet(pair(closed).west);
      const u = front.uvs.slice(0, front.columns).map(([value]) => value);
      u.slice(1).forEach((value, i) => expect(value).toBeGreaterThan(need(u[i])));
      expect(u.at(-1)).toBeCloseTo(1.4, 3);
      const row = rowOf(front, 0);
      const arc = (i: number) => planLength(row.slice(0, i + 1));
      for (let i = 0; i < u.length; i++) expect(u[i]).toBeCloseTo(arc(i), 6);
      const v = front.uvs.filter((_, i) => i % front.columns === 0).map(([, value]) => value);
      const height = boundsOf(front)[1][1] - boundsOf(front)[1][0];
      expect(v[0]).toBeCloseTo(height, 9);
      expect(v.at(-1)).toBeCloseTo(0, 9);
    }
  });

  it('draws a panel, front and lining, in at most 600 triangles', () => {
    for (const fabric of [0.3, 1.4, 4]) {
      const parts = windowParts(
        ID,
        values({ curtain: 'left', curtainFabric: fabric }),
        WEST,
      ).filter((p): p is Sheet => p.shape === 'sheet');
      const triangles = parts.reduce(
        (n, p) => n + 2 * (p.columns - 1) * (p.points.length / p.columns - 1),
        0,
      );
      expect(triangles, `fabric ${fabric}`).toBeLessThanOrEqual(600);
    }
  });

  it('never passes the cloth through the rod between eyelets, nor behind the box face', () => {
    for (let closed = 0; closed <= 1; closed += 0.1) {
      for (const parts of Object.values(pair(closed))) {
        const face = -0.24 - 0.3;
        for (const p of sheets(parts)) expect(boundsOf(p)[2][1]).toBeLessThan(face);
      }
    }
    for (const extent of [0.3, 0.7, 1.1, 1.4, 2]) {
      const wave = eyeletWave(1.4, extent, 0.05);
      const out = wave.out(1);
      wave.x.forEach((x, i) => {
        if (Math.abs(need(out[i])) >= 0.011) return;
        const nearest = Math.min(
          ...wave.eyelets.map((e) => Math.abs(e - x)),
          x,
          need(wave.x.at(-1)) - x,
        );
        expect(nearest, `extent ${extent} at ${x}`).toBeLessThan(1e-9);
      });
    }
  });

  it('opens into deep folds and closes into shallow waves', () => {
    const back = 0.11 - 0.013;
    const open = eyeletWave(1.4, 0.42, back);
    const closed = eyeletWave(1.4, 1.33, back);
    expect(open.eyelets).toHaveLength(8);
    expect(open.depth).toBeGreaterThan(0.07);
    expect(closed.depth).toBeLessThan(0.04);
    expect(Math.min(...open.out(1))).toBeGreaterThanOrEqual(-back);
  });

  it('stacks wider, not into the wall, when there is little room behind the rod', () => {
    const tight = eyeletWave(1.4, 0.42, 0.03);
    expect(tight.x.at(-1)).toBeGreaterThan(0.42);
    expect(tight.u.at(-1)).toBeCloseTo(1.4, 3);
    expect(Math.min(...tight.out(1))).toBeGreaterThanOrEqual(-0.03);
  });
});

describe('a fabric texture on the curtains', () => {
  const COLOR = defaultParams(need(catalog.get(ID)))['curtainColor'];
  const TEXTURE = { textureImageId: 'ai-11111111-1111-4111-8111-111111111111', textureMetres: 0.6 };
  const hung = (closed: number, over: ParamValues = TEXTURE) =>
    windowParts(ID, values({ curtain: 'right', curtainClosed: closed, ...over }), WEST).filter(
      (p) => p.role === 'curtain',
    );

  it('covers the front of each panel, and not its lining or the rod', () => {
    const parts = hung(0.5);
    const [front, lining] = sheets(parts);
    expect(front?.material?.texture).toEqual({
      imageId: TEXTURE.textureImageId,
      metres: TEXTURE.textureMetres,
    });
    expect(front?.material?.finish).toBe('fabric.weave');
    expect(front?.color).toBe(COLOR);
    expect(lining?.material?.texture).toBeUndefined();
    const rest = parts.filter((p) => p !== front);
    expect(rest.length).toBeGreaterThan(1);
    for (const part of rest) expect(part.material?.texture).toBeUndefined();
  });

  it('keeps its key whatever the curtain is closed to, so a slide keeps it', () => {
    const key = (closed: number) => {
      const texture = firstSheet(hung(closed)).material?.texture;
      return texture && customTextureKey(texture);
    };
    expect(key(0)).toBeDefined();
    expect(new Set([0, 0.3, 1].map(key)).size).toBe(1);
  });

  it('falls back to the curtain colour without one', () => {
    const front = firstSheet(hung(0.5, {}));
    expect(front.material?.texture).toBeUndefined();
    expect(front.color).toBe(COLOR);
  });
});

describe('daylight through the curtains', () => {
  const HEIGHT = 0.78;
  const lit = (closed: number) => {
    const [front, lining] = sheets(curtain('right', closed, WEST));
    const sheet = need(front);
    const weights = need(sheet.backlight);
    const points = sheet.points.map(([x, y, z]): Vec3 => [
      x + sheet.center[0],
      y + sheet.center[1],
      z + sheet.center[2],
    ]);
    return { sheet, lining: need(lining), weights, points };
  };

  it('lets the front of a closed panel pass the transmittance of the light in front of the opening, and none beside it', () => {
    const { sheet, lining, weights, points } = lit(1);
    expect(sheet.material?.backlit).toBe(true);
    expect(weights).toHaveLength(points.length);
    const over = points.flatMap(([x, y], i) =>
      Math.abs(x) < WIDTH / 2 - 0.05 && Math.abs(y) < HEIGHT / 2 - 0.05 ? [weights[i]] : [],
    );
    expect(over.length).toBeGreaterThan(10);
    for (const weight of over) expect(weight).toBe(CURTAIN_TRANSMITTANCE);
    const beside = points.flatMap(([x, y], i) =>
      Math.abs(x) > WIDTH / 2 + 0.05 || Math.abs(y) > HEIGHT / 2 + 0.05 ? [weights[i]] : [],
    );
    expect(beside.length).toBeGreaterThan(10);
    for (const weight of beside) expect(weight).toBe(0);
    expect(lining.material?.backlit).toBeUndefined();
    expect(lining.backlight).toBeUndefined();
  });

  it('passes no light where an open panel is stacked in front of the wall', () => {
    const { weights, points } = lit(0);
    const onWall = points.flatMap(([x], i) =>
      Math.abs(x) > WIDTH / 2 + 0.05 ? [need(weights[i])] : [],
    );
    expect(onWall.length).toBeGreaterThan(0);
    expect(Math.max(...onWall)).toBe(0);
  });
});
