import { catalog, effectiveParams, furnitureSize, HomeSeed } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import seedJson from '../../../../../data/homes/home.seed.json';
import { boundsOf } from '../../piece-page/Inspector';
import { BUDGETS } from '../../quality/perfReport';
import { partBatches } from '../../scene/PartsMesh';
import { veneerTint } from '../parts';
import { pieces } from '../registry';
import type { Part } from '../types';

const TYPES = [
  'kitchen.base-cabinet',
  'kitchen.wall-cabinet',
  'kitchen.tall-cabinet',
  'kitchen.wall-shelf',
];

function draw(id: string, overrides: Record<string, unknown> = {}) {
  const type = catalog.get(id)!;
  const { values } = effectiveParams(type, overrides);
  const size = furnitureSize(values);
  const ctx = { width: size.width, height: size.height, wallDepth: size.depth };
  return { parts: pieces.get(id)!.parts(values, ctx), size, values, ctx };
}

function the<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('the value is missing');
  return value;
}

const rect = (p: Part) => ({
  x: [p.center[0] - p.size[0] / 2, p.center[0] + p.size[0] / 2] as const,
  y: [p.center[1] - p.size[1] / 2, p.center[1] + p.size[1] / 2] as const,
});
const overlap = (a: readonly [number, number], b: readonly [number, number]) =>
  Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 1e-9;
const finishesOf = (parts: Part[]) => [...new Set(parts.map((p) => p.material?.finish))].sort();

const placed = HomeSeed.parse(structuredClone(seedJson))
  .placements.filter((p) => TYPES.includes(p.typeId))
  .map((p) => [p.typeId, p.params ?? {}] as [string, Record<string, unknown>]);
const EXTREMES: [string, Record<string, unknown>][] = [
  [
    'kitchen.base-cabinet',
    {
      width: 4.2,
      unitWidth: 0.3,
      fronts: 'drawers',
      sink: 'single',
      sinkAt: 0.6,
      hob: 'downdraft',
      hobAt: 2,
      oven: 'built-in',
      ovenAt: 3.5,
    },
  ],
  ['kitchen.base-cabinet', { width: 0.3, oven: 'built-in', sink: 'single', hob: 'induction' }],
  [
    'kitchen.base-cabinet',
    {
      width: 4.2,
      open: 1.1,
      leg: 'steel',
      legAt: 4.2,
      legInset: 0.66,
      hob: 'downdraft',
      hobAt: 1.2,
      hobUnit: 1.2,
      oven: 'built-in',
      ovenAt: 2.2,
      dishwasher: 'integrated',
      dishwasherAt: 0.3,
      sink: 'single',
      sinkAt: 2.9,
      sinkUnit: 0.3,
    },
  ],
  ['kitchen.base-cabinet', { width: 0.2, depth: 0.45, open: 4.2, leg: 'steel', legAt: 0.04 }],
  ['kitchen.wall-cabinet', { width: 1.8, doors: 4, frontStyle: 'handle' }],
  [
    'kitchen.wall-cabinet',
    {
      width: 0.65,
      height: 0.705,
      depth: 0.18,
      doors: 2,
      frontStyle: 'bottom-bar',
      shelf: 0.165,
      band: 0.05,
    },
  ],
  [
    'kitchen.wall-cabinet',
    { height: 0.3, depth: 0.15, shelf: 0.4, band: 0.1, frontStyle: 'handle' },
  ],
  ['kitchen.tall-cabinet', { door: 'solid' }],
  ['kitchen.tall-cabinet', { door: 'all-glass', width: 0.75, depth: 0.4, height: 1.6 }],
  ['kitchen.wall-shelf', { width: 4.2, rail: 'hooks', finish: 'wood.veneer' }],
  ['kitchen.wall-shelf', { width: 4.2, rail: 'hooks', railLength: 4.2, hooks: 28 }],
  ['kitchen.wall-shelf', { width: 1.36, depth: 0.18, back: 0.3, finish: 'wood.veneer' }],
  [
    'kitchen.base-cabinet',
    {
      width: 2.695,
      sink: 'single',
      sinkAt: 1.78,
      sinkWidth: 1.2,
      drainer: 'tray',
      tap: 'angular',
      splash: 0.36,
    },
  ],
];

describe('the kitchen pieces', () => {
  it('the home places kitchen pieces', () => {
    expect(placed.length).toBeGreaterThanOrEqual(7);
  });

  it.each([
    ...TYPES.map((id) => [id, {}] as [string, Record<string, unknown>]),
    ...placed,
    ...EXTREMES,
  ])(
    '%s %j stays in its footprint, on its floor, within a piece’s triangles and four meshes',
    (id, overrides) => {
      const { parts, size } = draw(id, overrides);
      const { min, max } = boundsOf(parts);
      expect(min[0]).toBeGreaterThanOrEqual(-size.width / 2 - 1e-9);
      expect(max[0]).toBeLessThanOrEqual(size.width / 2 + 1e-9);
      expect(min[2]).toBeGreaterThanOrEqual(-size.depth / 2 - 1e-9);
      expect(max[2]).toBeLessThanOrEqual(size.depth / 2 + 0.03 + 1e-9);
      if (id !== 'kitchen.wall-shelf') expect(min[1]).toBeGreaterThanOrEqual(-1e-9);
      const meshes = partBatches(parts);
      expect(meshes.reduce((n, m) => n + m.triangles, 0)).toBeLessThanOrEqual(
        BUDGETS.trianglesPerPiece,
      );
      expect(meshes.length).toBeLessThanOrEqual(4);
      for (const part of parts)
        for (const n of [...part.center, ...part.size]) expect(Number.isFinite(n)).toBe(true);
    },
  );

  it('every part names a finish: no part of a kitchen piece is a mesh of its own', () => {
    for (const [id, overrides] of [...placed, ...EXTREMES]) {
      const { parts } = draw(id, overrides);
      expect(
        parts.filter((p) => !p.material?.finish),
        id,
      ).toEqual([]);
    }
  });

  describe('base cabinet', () => {
    const base = (overrides: Record<string, unknown> = {}) =>
      draw('kitchen.base-cabinet', overrides);
    const fronts = (parts: Part[]) => parts.filter((p) => p.role === 'leaf');

    it('without an oven the units share the whole run', () => {
      const { parts } = base({ width: 2.4, unitWidth: 0.6, fronts: 'doors' });
      expect(fronts(parts)).toHaveLength(4);
      expect(parts.filter((p) => p.role === 'handle')).toHaveLength(4);
      for (const f of fronts(parts)) expect(f.size[0]).toBeCloseTo(0.6 - 0.003);
    });

    it('an oven is a unit of its own: fronts and handles stand beside it, a blind under it', () => {
      const { parts } = base({
        width: 3.38,
        unitWidth: 0.56,
        oven: 'built-in',
        ovenAt: 2.3,
        fronts: 'doors',
      });
      const oven = rect(parts.find((p) => p.role === 'body' && p.size[0] === 0.596)!);
      expect(oven.x[0]).toBeCloseTo(2.3 - 3.38 / 2 - 0.298);
      const beside = fronts(parts).filter((f) => !overlap(rect(f).x, oven.x));
      const under = fronts(parts).filter((f) => overlap(rect(f).x, oven.x));
      expect(beside).toHaveLength(5);
      expect(under).toHaveLength(1);
      expect(rect(under[0]!).y[1]).toBeLessThanOrEqual(oven.y[0] + 1e-9);
      expect(beside[0]!.size[0]).toBeCloseTo(2.002 / 4 - 0.003);
      expect(beside[4]!.size[0]).toBeCloseTo(0.782 - 0.003);
      const handles = parts.filter((p) => p.role === 'handle');
      expect(handles).toHaveLength(6);
      for (const h of handles.slice(0, 5)) {
        const b = boundsOf([h]);
        expect(overlap([b.min[0], b.max[0]], oven.x)).toBe(false);
      }
    });

    it('an oven at the end of the run leaves one stretch, and a strip too narrow for a unit has no handle', () => {
      const end = base({
        width: 2,
        oven: 'built-in',
        ovenAt: 0.3,
        fronts: 'doors',
        unitWidth: 0.7,
      });
      expect(fronts(end.parts)).toHaveLength(3);
      const strip = base({
        width: 2,
        oven: 'built-in',
        ovenAt: 0.4,
        fronts: 'doors',
        unitWidth: 0.7,
      });
      const narrow = fronts(strip.parts).filter((f) => f.size[0] < 0.15);
      expect(narrow).toHaveLength(1);
      expect(strip.parts.filter((p) => p.role === 'handle')).toHaveLength(3);
    });

    it('the unit width that is measured is the first stretch’s', () => {
      const { values, ctx } = base({ width: 3.38, unitWidth: 0.56, oven: 'built-in', ovenAt: 2.3 });
      const lines = pieces.get('kitchen.base-cabinet')!.dimensions(values, ctx);
      const unit = lines.find((l) => l.name === 'Unit width')!;
      expect(unit.value).toBeCloseTo(2.002 / 4);
      expect(lines[0]!.value).toBe(3.38);
    });

    it('an open stretch ends the units before the worktop: no carcass, plinth or front under it', () => {
      const { parts } = base({ width: 2.78, open: 0.54, splash: 0.28, fronts: 'doors' });
      const end = 2.78 / 2 - 0.54;
      const bodies = parts.filter((p) => p.role === 'body' && p.center[1] < 0.9);
      expect(bodies).toHaveLength(2);
      for (const p of [...bodies, ...fronts(parts)]) {
        expect(rect(p).x[0]).toBeGreaterThanOrEqual(-1.39 - 1e-9);
        expect(rect(p).x[1]).toBeLessThanOrEqual(end + 1e-9);
      }
      expect(Math.max(...bodies.map((p) => rect(p).x[1]))).toBeCloseTo(end);
      const board = boundsOf([the(parts.find((p) => p.role === 'board'))]);
      expect(board.max[0] - board.min[0]).toBeCloseTo(2.78);
      expect(the(parts.find((p) => p.role === 'body' && p.center[1] > 0.9)).size[0]).toBe(2.78);
      expect(parts.filter((p) => p.role === 'post')).toEqual([]);
    });

    it('a run that is all open is a worktop leaf: a board, and a leg where it is asked', () => {
      const bare = base({ width: 0.2, depth: 0.54, open: 0.2 }).parts;
      expect(bare.map((p) => p.role)).toEqual(['board']);
      const { parts } = base({
        width: 0.2,
        depth: 0.54,
        open: 4.2,
        leg: 'steel',
        legAt: 0.1,
        legInset: 0.27,
      });
      expect(parts.map((p) => p.role)).toEqual(['board', 'post']);
      const leg = the(parts[1]);
      expect(leg.shape).toBe('cylinder');
      expect(leg.material).toEqual({ finish: 'metal.brushed' });
      expect(leg.color).toBe('#b7b9bb');
      expect(leg.center[0]).toBeCloseTo(0);
      expect(leg.center[2]).toBeCloseTo(0);
      expect(leg.size).toEqual([0.06, 0.86, 0.06]);
      expect(rect(leg).y[0]).toBeCloseTo(0);
      expect(rect(leg).y[1]).toBeCloseTo(0.9 - 0.04);
    });

    it('a leg stands under the open stretch only: it stays clear of the units and of the worktop’s edges', () => {
      const legOf = (overrides: Record<string, unknown>) =>
        base({ width: 2, leg: 'steel', ...overrides }).parts.filter((p) => p.role === 'post');
      expect(legOf({})).toEqual([]);
      expect(legOf({ open: 0.05 })).toEqual([]);
      const [inUnits] = legOf({ open: 0.5, legAt: 0.2 });
      expect(the(inUnits).center[0]).toBeCloseTo(0.5 + 0.03);
      const [pastEnd] = legOf({ open: 0.5, legAt: 4, legInset: 0.66 });
      expect(the(pastEnd).center[0]).toBeCloseTo(1 - 0.03);
      expect(the(pastEnd).center[2]).toBeCloseTo(-0.3 + 0.03);
      const [front] = legOf({ open: 0.5, legAt: 1.75 });
      expect(the(front).center[0]).toBeCloseTo(0.75);
      expect(the(front).center[2]).toBeCloseTo(0.3 - 0.08);
    });

    it('a drawer unit under the hob is one unit: a shallow drawer over two deep ones, ordinary units beside it', () => {
      const { parts } = base({
        width: 2.78,
        open: 0.54,
        unitWidth: 0.64,
        hob: 'downdraft',
        hobAt: 1.14,
        hobUnit: 1,
        oven: 'built-in',
        ovenAt: 1.94,
      });
      const x = (from: number) => from - 2.78 / 2;
      const under = fronts(parts).filter((f) => Math.abs(f.center[0] - x(1.14)) < 1e-9);
      expect(under).toHaveLength(3);
      for (const f of under) expect(f.size[0]).toBeCloseTo(1 - 0.003);
      const heights = under.map((f) => f.size[1]).sort((a, b) => a - b);
      expect(heights[0]).toBeCloseTo(0.15 - 0.003);
      expect(heights[1]).toBeCloseTo((0.76 - 0.15) / 2 - 0.003);
      expect(heights[2]).toBeCloseTo(the(heights[1]));
      const top = the(under.find((f) => f.size[1] === heights[0]));
      expect(rect(top).y[1]).toBeCloseTo(0.86 - 0.0015);
      const first = fronts(parts).filter((f) => f.center[0] < x(0.64));
      expect(first).toHaveLength(2);
      for (const f of first) expect(f.size[0]).toBeCloseTo(0.64 - 0.003);
      expect(fronts(parts)).toHaveLength(6);
      expect(parts.filter((p) => p.role === 'handle')).toHaveLength(6);
      expect(base({ width: 2.78, hobAt: 1.14, hobUnit: 1 }).parts).toEqual(
        base({ width: 2.78 }).parts,
      );
    });

    it('a dishwasher and the unit under the sink have one full-height front each, and one that overlaps another is left out', () => {
      const run = {
        width: 2.695,
        unitWidth: 0.45,
        sink: 'single',
        sinkAt: 1.78,
        sinkUnit: 0.6,
        dishwasher: 'integrated',
      };
      const { parts } = base({ ...run, dishwasherAt: 1.18 });
      const full = fronts(parts).filter((f) => f.size[1] > 0.7);
      expect(full.map((f) => f.size[0])).toEqual([0.598 - 0.003, 0.6 - 0.003]);
      expect(the(full[0]).center[0]).toBeCloseTo(1.18 - 2.695 / 2);
      expect(the(full[1]).center[0]).toBeCloseTo(1.78 - 2.695 / 2);
      const south = fronts(parts).filter((f) => rect(f).x[1] < the(full[0]).center[0] - 0.29);
      expect(south).toHaveLength(4);
      for (const f of south) expect(f.size[0]).toBeCloseTo(0.881 / 2 - 0.003);
      expect(parts.filter((p) => p.role === 'handle')).toHaveLength(4 + 2 + 2);
      const clash = base({ ...run, dishwasherAt: 1.4 }).parts;
      expect(fronts(clash).filter((f) => f.size[1] > 0.7)).toHaveLength(1);
      expect(base({ width: 2.695, sinkUnit: 0.6 }).parts).toEqual(base({ width: 2.695 }).parts);
    });

    it('the open stretch is measured, and a leaf has no unit or plinth to measure', () => {
      const piece = the(pieces.get('kitchen.base-cabinet'));
      const run = base({ width: 2.78, open: 0.54 });
      const open = the(
        piece.dimensions(run.values, run.ctx).find((l) => l.name === 'Open stretch'),
      );
      expect(open.value).toBeCloseTo(0.54);
      const closed = base({ width: 2.78 });
      expect(piece.dimensions(closed.values, closed.ctx).map((l) => l.name)).toEqual([
        'Run length',
        'Depth',
        'Worktop height',
        'Unit width',
        'Plinth',
      ]);
      const leaf = base({ width: 0.2, open: 0.2 });
      expect(piece.dimensions(leaf.values, leaf.ctx).map((l) => l.name)).toEqual([
        'Run length',
        'Depth',
        'Open stretch',
      ]);
      const legged = base({ width: 0.2, open: 0.2, leg: 'steel' });
      expect(piece.dimensions(legged.values, legged.ctx).map((l) => l.name)).toEqual([
        'Run length',
        'Depth',
        'Worktop height',
        'Open stretch',
      ]);
      expect(base({ width: 0.2, sink: 'single', hob: 'induction' }).parts).toEqual(
        base({ width: 0.2 }).parts,
      );
    });

    it('the worktop is oak veneer stained to its colour, its grain along the run; a light one is lacquer', () => {
      const wood = base().parts.find((p) => p.role === 'board')!;
      expect(wood.material).toEqual({ finish: 'wood.veneer' });
      expect(wood.color).toBe(veneerTint('#4b3a2d'));
      expect(wood.rotationY).toBe(Math.PI / 2);
      const white = base({ worktopColor: '#f2f2f2' }).parts.find((p) => p.role === 'board')!;
      expect(white.material).toEqual({ finish: 'plastic.matt' });
      expect(white.color).toBe('#f2f2f2');
    });

    it('draws laminate, metal and veneer, and glass only for a hob or an oven', () => {
      expect(finishesOf(base().parts)).toEqual(['metal.brushed', 'plastic.matt', 'wood.veneer']);
      expect(finishesOf(base({ hob: 'induction' }).parts)).toEqual([
        'glass.clear',
        'metal.brushed',
        'plastic.matt',
        'wood.veneer',
      ]);
    });

    it('a sink has a rim, a bowl with its drain, grooves and a tap that rises behind the bowl', () => {
      const { parts, size } = base({ sink: 'single', sinkAt: 1.7, width: 2.095 });
      const without = base({ width: 2.095 }).parts;
      const sink = parts.filter((p) => p.role === 'detail');
      expect(without.filter((p) => p.role === 'detail')).toHaveLength(0);
      expect(sink.filter((p) => p.shape === 'extrude')).toHaveLength(3);
      const tap = sink.at(-2)!;
      expect(tap.shape).toBe('extrude');
      const { min, max } = boundsOf([tap]);
      expect(max[1] - size.height).toBeGreaterThan(0.3);
      expect(max[1] - size.height).toBeLessThan(0.45);
      expect(min[2]).toBeLessThan(-0.2);
      expect(max[2]).toBeGreaterThan(-0.08);
      expect(max[2]).toBeLessThan(0.05);
    });

    it('a wider sink keeps its bowl at the left, and a tray drainer has an outlet and a knob instead of grooves', () => {
      const run = { sink: 'single', sinkAt: 1.78, width: 2.695 };
      const grooved = base({ ...run, sinkWidth: 0.95 }).parts.filter((p) => p.role === 'detail');
      const tray = base({ ...run, sinkWidth: 0.95, drainer: 'tray' }).parts.filter(
        (p) => p.role === 'detail',
      );
      const rim = boundsOf([tray[0]!]);
      expect(rim.max[0] - rim.min[0]).toBeCloseTo(0.95);
      const bowl = boundsOf([tray[1]!]);
      expect(bowl.min[0] - rim.min[0]).toBeCloseTo(0.03);
      expect(bowl.max[0] - bowl.min[0]).toBeCloseTo(0.418);
      const round = (parts: Part[]) => parts.filter((p) => p.shape === 'cylinder');
      expect(round(tray).length - round(grooved).length).toBe(2);
      expect(grooved.length - tray.length).toBeGreaterThan(5);
      for (const part of round(tray).slice(1, 3)) {
        expect(boundsOf([part]).min[0]).toBeGreaterThan(bowl.max[0]);
        expect(boundsOf([part]).max[0]).toBeLessThan(rim.max[0]);
      }
    });

    it('an angular tap stands between bowl and drainer and reaches over the bowl', () => {
      const { parts, size } = base({
        sink: 'single',
        sinkAt: 1.78,
        sinkWidth: 0.95,
        tap: 'angular',
        width: 2.695,
      });
      const detail = parts.filter((p) => p.role === 'detail');
      const bowl = boundsOf([detail[1]!]);
      const tap = detail.filter((p) => p.shape === 'extrude').at(-1)!;
      const { min, max } = boundsOf([tap]);
      expect(max[1] - size.height).toBeGreaterThan(0.25);
      expect(max[1] - size.height).toBeLessThan(0.362);
      expect(max[0]).toBeGreaterThan(bowl.max[0]);
      expect(min[0]).toBeLessThan(bowl.max[0] - 0.05);
      expect(max[2]).toBeGreaterThan(min[2] + 0.1);
    });

    it('a splashback stands on the worktop along the back, as high as asked, and is absent at 0', () => {
      const plain = base({ width: 2 });
      const { parts, size } = base({ width: 2, splash: 0.28 });
      expect(parts.length - plain.parts.length).toBe(1);
      const splash = parts.find((p) => !plain.parts.some((q) => q.center[1] === p.center[1]))!;
      const { min, max } = boundsOf([splash]);
      expect([min[1], max[1]].map((y) => y - size.height)).toEqual([
        expect.closeTo(0),
        expect.closeTo(0.28),
      ]);
      expect(min[2]).toBeCloseTo(-size.depth / 2);
      expect(max[2] - min[2]).toBeLessThan(0.02);
      expect(max[0] - min[0]).toBeCloseTo(2);
    });
  });

  it('a wall cabinet has handles of metal only where its style asks for them', () => {
    expect(finishesOf(draw('kitchen.wall-cabinet').parts)).toEqual(['plastic.matt']);
    const { parts } = draw('kitchen.wall-cabinet', { doors: 2, width: 1.35, frontStyle: 'handle' });
    const handles = parts.filter((p) => p.role === 'handle');
    expect(handles).toHaveLength(2);
    expect(handles.map((h) => Math.sign(h.center[0]))).toEqual([-1, 1]);
    for (const h of handles) expect(h.size[1]).toBeCloseTo(0.12);
  });

  it('a wall cabinet’s open shelf is under its doors, its band over them, and its bars along their bottom', () => {
    const plain = draw('kitchen.wall-cabinet').parts;
    expect(draw('kitchen.wall-cabinet', { shelf: 0, band: 0 }).parts).toEqual(plain);
    expect(draw('kitchen.wall-cabinet', { shelf: 0.04, band: 0.004 }).parts).toEqual(plain);
    const { parts, size } = draw('kitchen.wall-cabinet', {
      width: 0.65,
      height: 0.705,
      doors: 2,
      frontStyle: 'bottom-bar',
      shelf: 0.165,
      band: 0.05,
    });
    const fronts = parts.filter((p) => p.role === 'leaf');
    expect(fronts).toHaveLength(3);
    const [band, ...doorLeaves] = fronts;
    expect(boundsOf([band!]).max[1]).toBeCloseTo(size.height - 0.0015);
    expect(boundsOf([band!]).min[1]).toBeCloseTo(size.height - 0.05 + 0.0015);
    for (const door of doorLeaves) {
      const { min, max } = boundsOf([door]);
      expect(min[1]).toBeCloseTo(0.165 + 0.0015);
      expect(max[1]).toBeCloseTo(size.height - 0.05 - 0.0015);
    }
    const body = boundsOf([parts[0]!]);
    expect(body.min[1]).toBeCloseTo(0.165);
    const open = parts.slice(1, 5).map((p) => boundsOf([p]));
    expect(Math.max(...open.map((b) => b.max[1]))).toBeCloseTo(0.165);
    expect(Math.min(...open.map((b) => b.min[1]))).toBeCloseTo(0);
    const handles = parts.filter((p) => p.role === 'handle').map((p) => boundsOf([p]));
    expect(handles).toHaveLength(2);
    for (const bar of handles) {
      expect(bar.max[0] - bar.min[0]).toBeCloseTo(0.1625);
      expect(bar.min[1]).toBeGreaterThan(0.165);
      expect(bar.max[1]).toBeLessThan(0.165 + 0.06);
    }
  });

  it('a tall cabinet’s glass door is a pane in a frame, the pane drawn last', () => {
    const { parts, size } = draw('kitchen.tall-cabinet');
    const pane = parts.at(-1)!;
    expect(pane.role).toBe('glass');
    expect(pane.material).toMatchObject({ finish: 'glass.clear', transparent: true });
    const frame = parts.filter((p) => p.role === 'leaf');
    expect(frame).toHaveLength(4);
    const { min, max } = boundsOf(frame);
    expect(max[0] - min[0]).toBeCloseTo(size.width - 0.003);
    expect(max[1] - min[1]).toBeCloseTo(size.height - 0.003);
    expect(pane.size[0]).toBeCloseTo(size.width - 0.003 - 0.04);
    const solid = draw('kitchen.tall-cabinet', { door: 'solid' }).parts;
    expect(solid.filter((p) => p.role === 'leaf')).toHaveLength(1);
    expect(solid.at(-1)!.role).toBe('handle');
  });

  it('a tall cabinet all of glass has a top and a base, glass round them and two doors with knobs', () => {
    const { parts, size } = draw('kitchen.tall-cabinet', { door: 'all-glass', width: 0.75 });
    const of = (role: Part['role']) => parts.filter((p) => p.role === role);
    const [glass, knobs] = [of('glass'), of('handle')];
    expect(of('body').map((p) => p.size)).toEqual([
      [0.75, 0.03, size.depth],
      [0.75, 0.03, size.depth],
    ]);
    expect([...of('leaf'), ...of('board')]).toHaveLength(0);
    expect(glass).toHaveLength(1 + 4 + 2 + 2);
    const three = draw('kitchen.tall-cabinet', { door: 'all-glass', shelves: 3 }).parts;
    const flat = three.filter((p) => p.role === 'glass' && p.size[1] < 0.01);
    expect(flat).toHaveLength(3);
    flat.forEach((shelf, index) =>
      expect(shelf.center[1] / size.height).toBeCloseTo((index + 1) / 4, 1),
    );
    for (const pane of glass) expect(pane.material?.opacity).toBeLessThan(0.3);
    expect(parts.slice(-glass.length)).toEqual(glass);
    const doors = glass.slice(-2);
    for (const door of doors) expect(door.center[2] + door.size[2] / 2).toBeCloseTo(size.depth / 2);
    const width = doors.map((d) => d.size[0]).reduce((sum, w) => sum + w, 0);
    expect(width).toBeCloseTo(0.75 - 2 * 0.006 - 0.003);
    expect(doors.map((d) => Math.sign(d.center[0]))).toEqual([-1, 1]);
    expect(knobs).toHaveLength(2);
    for (const knob of knobs) {
      expect(Math.abs(knob.center[0])).toBeLessThan(0.05);
      expect(knob.center[2] + knob.size[2] / 2).toBeLessThanOrEqual(size.depth / 2 + 0.03);
    }
  });

  it('a wall shelf of oak veneer is stained to its colour, a lacquered one keeps it', () => {
    const lacquer = draw('kitchen.wall-shelf').parts[0]!;
    expect(lacquer.material).toEqual({ finish: 'plastic.matt' });
    expect(lacquer.color).toBe('#3d2c20');
    const veneer = draw('kitchen.wall-shelf', { finish: 'wood.veneer' }).parts[0]!;
    expect(veneer.color).toBe(veneerTint('#3d2c20'));
    const pale = draw('kitchen.wall-shelf', { finish: 'wood.veneer', color: '#f0e6d2' }).parts[0]!;
    expect(pale.color).toBe('#ffffff');
    expect(veneer.rotationY).toBe(Math.PI / 2);
  });

  it('a back panel stands on the board’s back edge, in the board’s finish, and only when asked for', () => {
    expect(draw('kitchen.wall-shelf').parts).toHaveLength(1);
    const shelf = { width: 1.36, depth: 0.18, back: 0.16, finish: 'wood.veneer' };
    const { parts } = draw('kitchen.wall-shelf', shelf);
    const [board, back, ...rest] = parts;
    if (!board || !back) throw new Error('the shelf draws a board and a back panel');
    expect(rest).toEqual([]);
    expect(back.material).toEqual(board.material);
    expect(back.color).toBe(board.color);
    expect(back.center[1] - back.size[1] / 2).toBeCloseTo(0.03);
    expect(back.center[1] + back.size[1] / 2).toBeCloseTo(0.19);
    expect(back.center[2] - back.size[0] / 2).toBeCloseTo(-0.09);
    expect(back.size[2]).toBeLessThan(1.36);
  });

  it('the shelf’s rail is a round bar on two stand-offs', () => {
    const { parts } = draw('kitchen.wall-shelf', { rail: 'hooks', width: 2.27, railLength: 2.07 });
    const round = parts.filter((p) => p.shape === 'cylinder');
    expect(round).toHaveLength(3);
    const { min, max } = boundsOf([round[0]!]);
    expect(max[0] - min[0]).toBeCloseTo(2.07);
    expect(max[1] - min[1]).toBeCloseTo(0.012);
  });

  it('the rail has its own length, its place along the board and its number of hooks, and stays under the board', () => {
    const shelf = { rail: 'hooks', width: 2.62 };
    const { parts } = draw('kitchen.wall-shelf', {
      ...shelf,
      railLength: 0.68,
      railAt: 1.62,
      hooks: 3,
    });
    const bar = boundsOf([parts.filter((p) => p.shape === 'cylinder')[0]!]);
    expect(bar.max[0] - bar.min[0]).toBeCloseTo(0.68);
    expect((bar.max[0] + bar.min[0]) / 2).toBeCloseTo(1.62 - 2.62 / 2);
    const hooks = parts.filter((p) => p.shape === 'extrude');
    expect(hooks).toHaveLength(3);
    for (const hook of hooks) {
      expect(boundsOf([hook]).min[0]).toBeGreaterThan(bar.min[0]);
      expect(boundsOf([hook]).max[0]).toBeLessThan(bar.max[0]);
    }
    const none = draw('kitchen.wall-shelf', { ...shelf, hooks: 0 }).parts;
    expect(none.filter((p) => p.shape === 'extrude')).toHaveLength(0);
    const pushed = draw('kitchen.wall-shelf', { ...shelf, railLength: 4, railAt: 0.1 }).parts;
    const clamped = boundsOf([pushed.filter((p) => p.shape === 'cylinder')[0]!]);
    expect(clamped.min[0]).toBeGreaterThanOrEqual(-2.62 / 2);
    expect(clamped.max[0]).toBeLessThanOrEqual(2.62 / 2);
  });
});
