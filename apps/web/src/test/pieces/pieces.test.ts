import {
  brandTypeId,
  catalog,
  defineType,
  type Allowance,
  type CatalogType,
} from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import {
  box,
  cylinder,
  dimension,
  extrude,
  lathe,
  rod,
  roundedBox,
  tilted,
} from '../../catalog/parts';
import type { PieceContext, PieceModule } from '../../catalog/types';

const testPiece = (module: PieceModule): PieceModule => module;
import type { PieceCase } from './cases';
import { boundsOf } from './extent';
import { shrinkingOf } from './monotone';
import { findingsOf } from './properties';

const close = (bounds: number[][], expected: number[][]) =>
  bounds.forEach((span, i) =>
    span.forEach((value, j) => expect(value, `axis ${i}`).toBeCloseTo(expected[i]![j]!, 9)),
  );

describe('the box around a part', () => {
  it('follows a box as it turns and tilts', () => {
    close(boundsOf(box([1, 2, 3], [2, 4, 6], '#000000', 'body')), [
      [0, 2],
      [0, 4],
      [0, 6],
    ]);
    const quarter = { ...box([0, 0, 0], [2, 4, 6], '#000000', 'body'), rotationY: Math.PI / 2 };
    close(boundsOf(quarter), [
      [-3, 3],
      [-2, 2],
      [-1, 1],
    ]);
    const half = Math.SQRT1_2 * (2 + 6);
    close(boundsOf({ ...quarter, rotationY: Math.PI / 4 }), [
      [-half / 2, half / 2],
      [-2, 2],
      [-half / 2, half / 2],
    ]);
    close(boundsOf(tilted(box([0, 0, 0], [2, 4, 6], '#000000', 'body'), Math.PI / 2)), [
      [-1, 1],
      [-3, 3],
      [-2, 2],
    ]);
  });

  it('keeps a turned cylinder round and lays a tilted one down', () => {
    const post = cylinder([0, 0, 0], 2, 4, '#000000', 'body');
    close(boundsOf({ ...post, rotationY: Math.PI / 4 }), [
      [-1, 1],
      [-2, 2],
      [-1, 1],
    ]);
    close(boundsOf(tilted(post, Math.PI / 2)), [
      [-1, 1],
      [-1, 1],
      [-2, 2],
    ]);
  });

  it('rounds the corners of a turned rounded box', () => {
    const cushion = { ...roundedBox([0, 0, 0], [2, 2, 2], 1, '#000000', 'body'), rotationY: 0.7 };
    close(boundsOf(cushion), [
      [-1, 1],
      [-1, 1],
      [-1, 1],
    ]);
  });

  it('takes an outline and a profile as they are drawn', () => {
    const wedge = extrude(
      [0, 0, 0],
      [
        [0, 0],
        [4, 0],
        [0, 2],
      ],
      1,
      '#000000',
      'body',
    );
    close(boundsOf(wedge), [
      [0, 4],
      [0, 2],
      [-0.5, 0.5],
    ]);
    const cone = lathe(
      [0, 1, 0],
      [
        [0, 0],
        [2, 0],
        [0, 3],
      ],
      '#000000',
      'body',
    );
    close(boundsOf(cone), [
      [-2, 2],
      [1, 4],
      [-2, 2],
    ]);
    close([boundsOf(tilted(cone, Math.PI / 2))[1]], [[0.5, 4.5]]);
  });
});

const cube = (allowance?: Allowance): CatalogType =>
  defineType({
    id: 'furniture.cube',
    kind: 'furniture',
    family: 'furniture',
    name: 'Cube',
    description: 'A cube.',
    icon: '◻',
    placement: 'floor',
    mounting: 'floor',
    params: {},
    ...(allowance && { allowance }),
  });

const hole = (allowance?: Allowance): CatalogType =>
  defineType({
    id: 'window.plain',
    kind: 'openings',
    family: 'window',
    name: 'Plain window',
    description: 'A pane.',
    icon: '◻',
    placement: 'wall',
    openingTypes: ['window'],
    params: {},
    ...(allowance && { allowance }),
  });

const SIZE = { width: 1, height: 1, depth: 1 };
const solid = box([0, 0.5, 0], [1, 1, 1], '#000000', 'body');
const sized = [
  dimension([-0.5, 0, 0.5], [0.5, 0, 0.5], 1, 'Width'),
  dimension([0.5, 0, 0.5], [0.5, 1, 0.5], 1, 'Height'),
];

const piece = (overrides: Partial<PieceModule>): PieceModule => ({
  id: brandTypeId('furniture.cube'),
  parts: () => [solid],
  dimensions: () => sized,
  ...overrides,
});

const placed: PieceCase = {
  name: 'default',
  values: SIZE,
  ctx: { width: 1, height: 1, wallDepth: 1 },
};

const said = (type: CatalogType, module: PieceModule, c = placed) =>
  findingsOf(type, module, c).map((f) => `${f.property}: ${f.what}`);

const joined = (parts: ReturnType<typeof box>[]) =>
  findingsOf(cube(), piece({ parts: () => parts }), placed)
    .map((f) => f.property)
    .filter((property) => property === 'attached' || property === 'slits');

describe('the properties of a piece', () => {
  it('finds nothing on a piece that is its size', () => {
    expect(said(cube(), piece({}))).toEqual([]);
  });

  it('builds: a throw, a number that is not finite, a part without a size', () => {
    expect(
      said(
        cube(),
        piece({
          dimensions: () => {
            throw new Error('no width');
          },
        }),
      ),
    ).toEqual(['builds: dimensions throws: no width']);
    expect(
      said(
        cube(),
        piece({ parts: () => [solid, box([0, 0.5, 0], [1, 0, 1], '#000000', 'detail')] }),
      ),
    ).toEqual(['builds: part 1 (detail, box) has size 0 along y']);
    expect(said(cube(), piece({ parts: () => [{ ...solid, rotationY: Number.NaN }] }))[0]).toBe(
      'builds: parts[0].rotationY is NaN',
    );
  });

  it('inside: a part past the size, unless the type declares the reach', () => {
    const handle = box([0, 0.5, 0.515], [0.2, 0.02, 0.03], '#000000', 'handle');
    const module = piece({ parts: () => [solid, handle] });
    expect(said(cube(), module)).toEqual([
      'inside: part 1 (handle, box) is 30.0 mm in front of the declared size: z 0.5300 past 0.5000',
    ]);
    expect(said(cube({ front: 0.03, why: 'The handle.' }), module)).toEqual([]);
    expect(said(cube({ front: 0.02, why: 'The handle.' }), module)).toHaveLength(1);
  });

  it('inside: a turned part is measured as it is drawn', () => {
    const turned = { ...box([0, 0.5, 0], [1, 1, 1], '#000000', 'body'), rotationY: Math.PI / 4 };
    expect(said(cube(), piece({ parts: () => [solid, turned] }))).toHaveLength(4);
  });

  it('dimensions: a value that is not its line, an end that is on no face', () => {
    expect(
      said(
        cube(),
        piece({ dimensions: () => [dimension([-0.5, 0, 0.5], [0.5, 0, 0.5], 0.9, 'Width')] }),
      ),
    ).toEqual(['dimensions: "Width" says 0.9000 and is drawn 1.0000 long']);
    expect(
      said(
        cube(),
        piece({ dimensions: () => [dimension([-0.5, 0, 0.5], [0.4, 0, 0.5], 0.9, 'Width')] }),
      ),
    ).toEqual(['dimensions: "Width" ends 100.0 mm from the nearest face of a part']);
  });

  it('dimensions: the middle of a reveal between two fronts counts, a wider gap does not', () => {
    const fronts = (gap: number) =>
      piece({
        parts: () => [
          box([0, 0.5, -0.05], [1, 1, 0.9], '#000000', 'body'),
          box([0, 0.25 - gap / 4, 0.45], [1, 0.5 - gap / 2, 0.1], '#000000', 'leaf'),
          box([0, 0.75 + gap / 4, 0.45], [1, 0.5 - gap / 2, 0.1], '#000000', 'leaf'),
        ],
        dimensions: () => [dimension([0.5, 0, 0.5], [0.5, 0.5, 0.5], 0.5, 'Lower door')],
      });
    expect(said(cube(), fronts(0.006))).toEqual([]);
    expect(said(cube(), fronts(0.02))).toEqual([
      'dimensions: "Lower door" ends 10.0 mm from the nearest face of a part',
    ]);
  });

  it('dimensions: the centre line of a round bar counts, the middle of a board does not', () => {
    const drop = (rail: ReturnType<typeof box>) =>
      said(
        cube({ below: 0.2, why: 'A rail.' }),
        piece({
          parts: () => [solid, box([0, -0.047, 0], [0.02, 0.094, 0.02], '#000000', 'detail'), rail],
          dimensions: () => [dimension([0, -0.1, 0], [0, 0, 0], 0.1, 'Rail below')],
        }),
      );
    expect(drop(rod([0, -0.1, 0], 0.012, 0.6, '#000000', 'detail'))).toEqual([]);
    expect(drop(box([0, -0.1, 0], [0.6, 0.012, 0.012], '#000000', 'detail'))).toEqual([
      'dimensions: "Rail below" starts 6.0 mm from the nearest face of a part',
    ]);
  });

  it('dimensions: a grown shape may fall short of its measure by its nominal fraction', () => {
    const bush = piece({ parts: () => [box([0, 0.48, 0], [1, 0.96, 1], '#000000', 'body')] });
    expect(said(cube(), bush)).toHaveLength(1);
    expect(said(cube({ nominal: 0.05, why: 'A grown shape.' }), bush)).toEqual([]);
  });

  it('attached: a part that nothing leads to the floor from, however near', () => {
    const legs = box([0, 0.2, 0], [1, 0.4, 1], '#000000', 'frame');
    const top = (gap: number) => box([0, 0.7 + gap / 2, 0], [1, 0.6 - gap, 1], '#000000', 'board');
    expect(said(cube(), piece({ parts: () => [legs, top(0)] }))).toEqual([]);
    expect(said(cube(), piece({ parts: () => [legs, top(0.03)] }))).toEqual([
      'attached: part 1 (board, box) floats: nothing it touches leads to what the piece is mounted on, and it is 30.0 mm from part 0 (frame, box)',
    ]);
    const lamp = box([0, 0.9, 0], [0.2, 0.2, 0.2], '#000000', 'detail');
    const shade = box([0, 0.75, 0], [0.4, 0.1, 0.4], '#000000', 'detail');
    expect(joined([legs, top(0), lamp, shade])).toEqual([]);
    expect(joined([legs, lamp, shade])).toEqual(['attached', 'attached']);
  });

  it('attached: a leaning part is measured as it is drawn, not by its box', () => {
    const seat = box([0, 0.2, 0], [1, 0.4, 1], '#000000', 'body');
    const back = (lift: number) =>
      tilted(box([0, 0.7 + lift, -0.3], [1, 0.6, 0.1], '#000000', 'body'), -0.3);
    const lowest = boundsOf(back(0))[1][0];
    expect(lowest).toBeLessThan(0.4);
    expect(joined([seat, back(0)])).toEqual([]);
    expect(joined([seat, back(0.41 - lowest)])).toEqual(['attached', 'slits']);
    expect(joined([seat, back(0.45 - lowest)])).toEqual(['attached']);
  });

  it('attached: a wall piece hangs on its wall, a piece that stands at a wall may lean on it', () => {
    const hung = { ...cube(), mounting: 'wall' as const, elevation: 1.3 };
    const cabinet = (off: number) =>
      piece({ parts: () => [box([0, 0.5, off / 2], [1, 1, 1 - off], '#000000', 'body')] });
    expect(said(hung, cabinet(0))).toEqual([]);
    expect(said(hung, cabinet(0.02)).map((line) => line.slice(0, 8))).toEqual(['attached']);
    const rail = piece({
      parts: () => [solid, box([0, 1.5, -0.45], [0.1, 0.4, 0.1], '#000000', 'detail')],
    });
    const tall = { above: 1, why: 'A rail on the wall.' };
    expect(said(cube(tall), rail).map((line) => line.slice(0, 8))).toEqual(['attached']);
    expect(said({ ...cube(tall), snapping: { wall: 'back' } }, rail)).toEqual([]);
  });

  it('attached: a piece for a corner hangs a fitting on its side wall too, the one its corner names', () => {
    const tall = { above: 1, why: 'A fitting on the wall.' };
    const atWall = { ...cube(tall), snapping: { wall: 'back' as const } };
    const corner = catalog.get('bath.shower')?.params.corner;
    if (!corner) throw new Error('the shower has a corner');
    const inCorner = { ...atWall, params: { corner } };
    const fitting = (side: 1 | -1) =>
      piece({
        parts: () => [solid, box([side * 0.45, 1.5, 0], [0.1, 0.1, 0.1], '#000000', 'detail')],
      });
    const on = (side: string): PieceCase => ({ ...placed, values: { ...SIZE, corner: side } });
    const floats = (lines: string[]) => lines.map((line) => line.slice(0, 8));
    expect(said(inCorner, fitting(-1), on('left'))).toEqual([]);
    expect(said(inCorner, fitting(1), on('right'))).toEqual([]);
    expect(floats(said(inCorner, fitting(1), on('left')))).toEqual(['attached']);
    expect(floats(said(inCorner, fitting(-1), on('right')))).toEqual(['attached']);
    expect(floats(said(atWall, fitting(-1), on('left')))).toEqual(['attached']);
  });

  it('slits: one part just over another, unless it is a reveal, a part is between, or it is the declared clearance', () => {
    const base = box([0, 0.2, 0], [1, 0.4, 1], '#000000', 'body');
    const side = box([0.45, 0.5, 0], [0.1, 1, 1], '#000000', 'body');
    const lid = (gap: number, role: 'body' | 'leaf' = 'body') =>
      box([-0.05, 0.7 + gap / 2, 0], [0.9, 0.6 - gap, 1], '#000000', role);
    const slits = (type: CatalogType, parts: ReturnType<typeof box>[]) =>
      said(type, piece({ parts: () => parts })).filter((line) => line.startsWith('slits'));
    expect(slits(cube(), [base, side, lid(0)])).toEqual([]);
    expect(slits(cube(), [base, side, lid(0.008)])).toEqual([
      'slits: part 2 (body, box) is 8.0 mm over part 0 (body, box) with nothing between them: a slit',
    ]);
    expect(slits(cube(), [base, side, lid(0.019)])).toHaveLength(1);
    expect(slits(cube(), [base, side, lid(0.03)])).toEqual([]);
    expect(slits(cube(), [base, side, lid(0.006)])).toEqual([]);
    expect(slits(cube(), [base, side, lid(0.008, 'leaf')])).toHaveLength(1);
    const filler = box([0, 0.404, 0], [0.5, 0.008, 0.5], '#000000', 'detail');
    expect(slits(cube(), [base, side, lid(0.008), filler])).toEqual([]);
    const hanging = { clearance: 0.0125, why: 'A bin hangs clear.' };
    expect(slits(cube(hanging), [base, side, lid(0.0125)])).toEqual([]);
    expect(slits(cube(hanging), [base, side, lid(0.008)])).toHaveLength(1);
  });

  it('emitters: a light outside the size, unless declared', () => {
    const lamp = piece({
      emits: () => [{ position: [0, -0.25, 0], color: '#ffffff', intensity: 1, range: 1 }],
    });
    expect(said(cube(), lamp)).toEqual([
      'emitters: emitter 0 is 250.0 mm outside the declared size',
    ]);
    expect(said(cube({ emitter: 0.25, why: 'The light hangs low.' }), lamp)).toEqual([]);
  });

  it('sections: a shape outside the outline', () => {
    const cut = piece({
      section: () => [{ role: 'body', color: '#000000', z: [-0.5, 0.6], y: [0, 1] }],
    });
    expect(said(cube(), cut)).toEqual([
      'sections: section shape 0 (body) is 100.0 mm outside the declared size along z',
    ]);
  });
});

describe('a size that grows', () => {
  const sized: CatalogType = {
    ...cube(),
    params: {
      width: {
        type: 'length',
        tier: 'basic',
        label: 'Width',
        default: 1,
        min: 0.5,
        max: 2,
        step: 0.001,
      },
      height: {
        type: 'length',
        tier: 'basic',
        label: 'Height',
        default: 1,
        min: 1,
        max: 1,
        step: 0.001,
      },
      depth: {
        type: 'length',
        tier: 'basic',
        label: 'Depth',
        default: 1,
        min: 1,
        max: 1,
        step: 0.001,
      },
    },
  };
  const wide = (width: (asked: number) => number) =>
    testPiece({
      id: brandTypeId('furniture.cube'),
      parts: (values) => [box([0, 0.5, 0], [width(Number(values.width)), 1, 1], '#000000', 'body')],
      dimensions: () => [],
    });

  it('never makes the piece smaller', () => {
    expect(
      shrinkingOf(
        sized,
        wide((asked) => asked),
      ),
    ).toEqual([]);
    expect(
      shrinkingOf(
        sized,
        wide((asked) => Math.min(asked, 1.2)),
      ),
    ).toEqual([]);
    const folded = shrinkingOf(
      sized,
      wide((asked) => (asked > 1.4 ? asked - 0.5 : asked)),
    );
    expect(folded.map((f) => f.property)).toContain('monotone');
    expect(folded[0]!.what).toMatch(
      /^width 1\.\d+ to 1\.\d+ makes the piece \d+\.\d mm smaller along x \(default\)$/,
    );
  });
});

describe('a piece in a wall opening', () => {
  const pane = box([0, 0, 0], [1, 1, 0.1], '#000000', 'glass');
  const curtain = (bottom: number, top: number) =>
    box([0, (bottom + top) / 2, -0.25], [1, top - bottom, 0.04], '#000000', 'curtain');
  const window = (parts: ReturnType<typeof box>[]) =>
    testPiece({ id: brandTypeId('window.plain'), parts: () => parts, dimensions: () => [] });
  const inWall = (ctx: Partial<PieceContext>): PieceCase => ({
    name: 'default',
    values: {},
    ctx: { width: 1, height: 1, wallDepth: 0.4, ...ctx },
  });
  const drapes: Allowance = { front: 0.1, above: 0.2, toFloor: true, why: 'The curtain.' };

  it('reaches the floor only when the type says so', () => {
    const toFloor = window([pane, curtain(-1.4, 0.6)]);
    expect(said(hole(drapes), toFloor, inWall({ sill: 0.9 }))).toEqual([]);
    expect(
      said(hole({ front: 0.1, above: 0.2, why: 'A blind.' }), toFloor, inWall({ sill: 0.9 })),
    ).toEqual([
      'inside: part 1 (curtain, box) is 900.0 mm below the declared size: y -1.4000 past -0.5000',
    ]);
  });

  it('stays over the floor and under the ceiling of its room', () => {
    expect(said(hole(drapes), window([pane, curtain(-1.4, 0.6)]), inWall({ sill: 0.8 }))).toEqual([
      'inside: part 1 (curtain, box) is 100.0 mm below the declared size: y -1.4000 past -1.3000',
      'inside: part 1 (curtain, box) is 100.0 mm under the floor of its room: y -1.4000 past -1.3000',
    ]);
    expect(
      said(hole(drapes), window([pane, curtain(-1.4, 0.6)]), inWall({ sill: 0.9, headroom: 0.05 })),
    ).toEqual([
      'inside: part 1 (curtain, box) is 50.0 mm over the ceiling of its room: y 0.6000 past 0.5500',
    ]);
  });

  it('takes the room side from the context', () => {
    const outdoors = said(
      hole(drapes),
      window([pane, curtain(-1.4, 0.6)]),
      inWall({ sill: 0.9, outside: -1 }),
    );
    expect(outdoors).toEqual([
      'inside: part 1 (curtain, box) is 70.0 mm behind the declared size: z -0.2700 past -0.2000',
    ]);
  });

  it('accepts the floor as the start of a sill line', () => {
    const lined = testPiece({
      id: brandTypeId('window.plain'),
      parts: () => [pane],
      dimensions: () => [dimension([-0.5, -1.4, 0], [-0.5, -0.5, 0], 0.9, 'Sill height')],
    });
    expect(said(hole(), lined, inWall({ sill: 0.9 }))).toEqual([]);
    expect(said(hole(), lined, inWall({ sill: 0.7 }))).toHaveLength(1);
  });
});
