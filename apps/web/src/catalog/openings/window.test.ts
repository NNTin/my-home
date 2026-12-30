import { catalog, defaultParams, type ParamValues } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { boundsOf } from '../../test/pieces/extent';
import type { Part, PieceContext } from '../types';
import { windowParts } from './window';

const ID = 'window.tilt-turn';
const values = (over: ParamValues = {}) => ({ ...defaultParams(catalog.get(ID)!), ...over });
const ctx = (outside: 1 | -1 = 1): PieceContext => ({
  width: 1.0,
  height: 1.0,
  wallDepth: 0.36,
  sill: 1.1,
  outside,
});
const of = (parts: Part[], role: Part['role']) => parts.filter((p) => p.role === role);
const zs = (p: Part) => [p.center[2] - p.size[2] / 2, p.center[2] + p.size[2] / 2] as const;

describe('windowParts', () => {
  it('draws frame, sash, glass, handle, hinges, the window board and the outside sill', () => {
    const parts = windowParts(ID, values(), ctx());
    expect(of(parts, 'frame')).toHaveLength(4);
    expect(of(parts, 'sash')).toHaveLength(4);
    expect(of(parts, 'glass')).toHaveLength(1);
    expect(of(parts, 'handle')).toHaveLength(2);
    expect(of(parts, 'detail')).toHaveLength(2);
    expect(of(parts, 'board')).toHaveLength(1);
    expect(of(parts, 'sill')).toHaveLength(1);
    expect(of(parts, 'shutter')).toHaveLength(0);
    expect(of(parts, 'curtain')).toHaveLength(0);
    expect(
      parts.filter((p) => p.role !== 'glass').every((p) => p.material?.finish === 'plastic.matt'),
    ).toBe(true);
    expect(of(parts, 'glass')[0]!.material).toMatchObject({
      finish: 'glass.clear',
      transparent: true,
    });
    expect(parts.filter((p) => p.shape === 'roundedBox').map((p) => p.role)).toEqual([
      'handle',
      'board',
    ]);
    for (const p of parts)
      if (p.shape === 'roundedBox') expect(p.radius).toBeLessThanOrEqual(Math.min(...p.size) / 2);
  });

  it('a curtain is cloth with a lining, on a lacquered rod with its caps and brackets', () => {
    const parts = of(windowParts(ID, values({ curtain: 'both' }), ctx()), 'curtain');
    const cloth = parts.filter((p) => p.shape === 'sheet');
    expect(cloth).toHaveLength(4);
    expect(cloth.map((p) => p.material?.finish)).toEqual(Array(4).fill('fabric.weave'));
    expect(cloth.map((p) => p.color)).toEqual(['#9ea596', '#f2f0ea', '#9ea596', '#f2f0ea']);
    const metal = parts.filter((p) => p.shape !== 'sheet');
    expect(metal.every((p) => p.material?.finish === 'plastic.matt')).toBe(true);
    expect(metal.filter((p) => p.shape === 'cylinder')).toHaveLength(3);
  });

  it.each([1, -1] as const)(
    'puts the board in the room and the sill outdoors (outdoors at %i z)',
    (outside) => {
      const parts = windowParts(ID, values(), ctx(outside));
      const d = 0.36;
      const [board] = of(parts, 'board');
      const [sill] = of(parts, 'sill');
      const frame = of(parts, 'frame')[0]!;
      const out = (z: number) => z * outside;
      expect(Math.max(...zs(sill!).map(out))).toBeCloseTo(d / 2 + 0.05, 9);
      expect(Math.min(...zs(board!).map(out))).toBeCloseTo(-d / 2 - 0.03, 9);
      expect(Math.max(...zs(frame).map(out))).toBeCloseTo(d / 2 - 0.12, 9);
      expect(Math.min(...zs(frame).map(out))).toBeCloseTo(d / 2 - 0.19, 9);
    },
  );

  it.each([2, 3, 4])(
    'adds a mullion between each two of %i sashes, each with its own sash',
    (n) => {
      const w = 2;
      const parts = windowParts(ID, values({ sashes: n }), { ...ctx(), width: w });
      const mullions = of(parts, 'frame').slice(4);
      expect(mullions).toHaveLength(n - 1);
      mullions.forEach((m, i) =>
        expect(m.center[0]).toBeCloseTo(-w / 2 + 0.065 + ((w - 0.13) * (i + 1)) / n, 9),
      );
      expect(of(parts, 'sash')).toHaveLength(4 * n);
      expect(of(parts, 'glass')).toHaveLength(n);
    },
  );

  it('draws frosted glazing pale and nearly opaque, and clear glazing as before', () => {
    const glass = (over: ParamValues) =>
      of(windowParts(ID, values(over), ctx()), 'glass').map((pane) => ({
        color: pane.color,
        opacity: pane.material?.opacity,
        size: pane.size,
      }));
    const [clear] = glass({});
    expect(glass({ glazing: 'clear' })).toEqual([clear]);
    expect(clear).toMatchObject({ color: '#a8d4ff', opacity: 0.35 });
    expect(glass({ glazing: 'frosted' })).toEqual([
      { color: '#e6ebea', opacity: 0.92, size: clear?.size },
    ]);
  });

  it('puts the handle on the side the use asks for, as seen from the room', () => {
    const handleX = (over: ParamValues, outside: 1 | -1) =>
      of(windowParts(ID, values(over), ctx(outside)), 'handle')[0]!.center[0];
    expect(handleX({ handleSide: 'right' }, 1)).toBeLessThan(0);
    expect(handleX({ handleSide: 'left' }, 1)).toBeGreaterThan(0);
    expect(handleX({ handleSide: 'right' }, -1)).toBeGreaterThan(0);
    const two = of(windowParts(ID, values({ sashes: 2 }), { ...ctx(), width: 1.6 }), 'handle');
    const plates = two.filter((h) => h.size[1] === 0.075).map((h) => h.center[0]);
    expect(plates).toHaveLength(2);
    expect(Math.abs(plates[0]!)).toBeLessThan(0.2);
    expect(Math.abs(plates[1]!)).toBeLessThan(0.2);
  });

  it('draws a roller shutter outside or inside, closed by its fraction', () => {
    const slats = (over: ParamValues) =>
      of(windowParts(ID, values(over), ctx()), 'shutter').filter(
        (p) => p.color === values().shutterColor,
      );
    expect(of(windowParts(ID, values({ shutter: 'outside' }), ctx()), 'shutter')).toHaveLength(3);
    expect(slats({ shutter: 'outside', shutterClosed: 0 })).toHaveLength(0);
    const [half] = slats({ shutter: 'outside', shutterClosed: 0.5 });
    expect(half!.size[1]).toBeCloseTo(0.5, 9);
    expect(half!.center[1] + half!.size[1] / 2).toBeCloseTo(0.5, 9);
    const box = (shutter: string) =>
      of(windowParts(ID, values({ shutter }), ctx()), 'shutter').find((p) => p.center[1] > 0.5)!;
    expect(zs(box('outside'))[0]).toBeCloseTo(0.18, 9);
    expect(zs(box('inside'))[1]).toBeCloseTo(-0.18, 9);
    const [inside] = slats({ shutter: 'inside', shutterClosed: 1 });
    expect(zs(inside!)[1]).toBeLessThan(0.18);
    expect(zs(inside!)[0]).toBeGreaterThan(0.06);
  });

  const found = <T>(value: T | undefined): T => {
    if (value === undefined) throw new Error('no such part');
    return value;
  };
  const rodOf = (parts: Part[]) => found(parts.find((p) => p.shape === 'cylinder'));
  const panelsOf = (parts: Part[]) =>
    parts.filter((p) => p.shape === 'sheet').filter((_, i) => i % 2 === 0);
  const xs = (p: Part) => boundsOf(p)[0];
  const ys = (p: Part) => boundsOf(p)[1];
  const zOf = (p: Part) => boundsOf(p)[2];
  const curtain = (over: ParamValues, hole: PieceContext = ctx()) =>
    of(windowParts(ID, values({ curtain: 'both', ...over }), hole), 'curtain');

  it('keeps the curtain rod under the ceiling when there is little room above the hole', () => {
    const rod = (headroom?: number) =>
      rodOf(curtain({}, { ...ctx(), ...(headroom !== undefined && { headroom }) }));
    const top = (p: Part) => ys(p)[1];
    expect(rod().center[1]).toBeCloseTo(0.5 + 0.15, 9);
    expect(rod(0.6).center[1]).toBeCloseTo(0.5 + 0.15, 9);
    expect(top(rod(0.1))).toBeCloseTo(0.5 + 0.1 - 0.03, 9);
    for (const p of curtain({}, { ...ctx(), headroom: 0.1 }))
      expect(top(p)).toBeLessThan(0.5 + 0.1);
    expect(top(rod(0))).toBeCloseTo(0.5, 9);
    expect(top(rod(0.02))).toBeCloseTo(0.5 + 0.02, 9);
  });

  it('hangs a curtain from a rod to the floor; closing spreads the panels', () => {
    const open = panelsOf(curtain({}));
    expect(open).toHaveLength(2);
    expect(ys(open[0]!)[0]).toBeCloseTo(-0.5 - 1.1 + 0.015, 9);
    const width = (p: Part) => xs(p)[1] - xs(p)[0];
    expect(width(open[0]!)).toBeCloseTo(0.3 * 1.4, 9);
    const closed = panelsOf(curtain({ curtainClosed: 1 }));
    expect(width(closed[0]!)).toBeCloseTo(0.75 - 0.01, 9);
    for (const p of open) expect(zOf(p)[1]).toBeLessThan(-0.18);
    expect(panelsOf(curtain({ curtain: 'left' }))[0]!.center[0]).toBeGreaterThan(0);
    expect(panelsOf(curtain({ curtain: 'right' }))[0]!.center[0]).toBeLessThan(0);
  });

  it('ends a curtain above the floor by its hem, and keeps a panel when the hem is over the rod', () => {
    const panel = (curtainHem: number, hole = ctx()) =>
      found(panelsOf(curtain({ curtain: 'left', curtainHem }, hole))[0]);
    const bottom = (p: Part) => ys(p)[0];
    expect(bottom(panel(0))).toBeCloseTo(-0.5 - 1.1 + 0.015, 9);
    expect(bottom(panel(0.4))).toBeCloseTo(-0.5 - 1.1 + 0.4, 9);
    expect(ys(panel(1.5))[1] - bottom(panel(1.5))).toBeGreaterThan(0.04);
    const unknownFloor: PieceContext = { width: 1, height: 1, wallDepth: 0.36, outside: 1 };
    expect(bottom(panel(0.4, unknownFloor))).toBeCloseTo(-0.5 - 0.15, 9);
  });

  it('hangs the rod on the face of a lowered box that leaves it no room, the panels in front of it', () => {
    const drawn = (step?: PieceContext['ceilingStep'], headroom = 0) =>
      curtain({}, { ...ctx(), headroom, ...(step && { ceilingStep: step }) });
    expect(rodOf(drawn()).center[2]).toBeCloseTo(-0.18 - 0.14, 9);
    const onFace = drawn({ reach: 0.3, headroom: 0.12 });
    expect(rodOf(onFace).center[2]).toBeCloseTo(-0.18 - 0.3 - 0.11, 9);
    expect(rodOf(onFace).center[1]).toBeCloseTo(0.5 + 0.06, 9);
    for (const p of onFace) expect(zOf(p)[1]).toBeLessThanOrEqual(-0.18 - 0.3 + 1e-9);
    expect(rodOf(drawn({ reach: 0.3, headroom: 0.5 })).center[1]).toBeCloseTo(0.5 + 0.15, 9);
    expect(rodOf(drawn({ reach: 0.3, headroom: 0.03 })).center[2]).toBeCloseTo(-0.18 - 0.14, 9);
    expect(rodOf(drawn({ reach: 0.3, headroom: 0.6 }, 0.4)).center[2]).toBeCloseTo(-0.18 - 0.14, 9);
  });

  it('ends the rod and the panels in the middle of the pier to the next opening', () => {
    const drawn = (pier?: PieceContext['pier']) =>
      curtain({ curtainClosed: 1 }, { ...ctx(), ...(pier && { pier }) });
    const near = (ends: readonly number[]): unknown[] =>
      ends.map((x): unknown => expect.closeTo(x, 9));
    expect(xs(rodOf(drawn()))).toEqual(near([-0.75, 0.75]));
    const beside = drawn({ after: 0.1 });
    expect(xs(rodOf(beside))).toEqual(near([-0.75, 0.6]));
    const panels = panelsOf(beside).flatMap(xs);
    expect([Math.min(...panels), Math.max(...panels)]).toEqual(near([-0.75, 0.6]));
    expect(xs(rodOf(drawn({ before: 0, after: 1 })))).toEqual(near([-0.5, 0.75]));
  });

  describe('blinds', () => {
    const blind = (over: ParamValues, hole = ctx()) =>
      of(windowParts(ID, values(over), hole), 'blind');
    const glassOf = (over: ParamValues = {}, hole = ctx()) =>
      of(windowParts(ID, values(over), hole), 'glass');
    const turned = (p: Part) => Math.abs(Math.sin(p.rotationY)) > 0.5;
    const worldZ = (p: Part) => {
      const half = (turned(p) ? p.size[0] : p.size[2]) / 2;
      return [p.center[2] - half, p.center[2] + half] as const;
    };
    const worldX = (p: Part) => {
      const half = (turned(p) ? p.size[2] : p.size[0]) / 2;
      return [p.center[0] - half, p.center[0] + half] as const;
    };
    const sashFace = (outside: 1 | -1) =>
      Math.min(
        ...of(windowParts(ID, values(), ctx(outside)), 'sash').flatMap((p) =>
          zs(p).map((z) => z * outside),
        ),
      );
    const across = (p: Part) => [p.center[0] - p.size[0] / 2, p.center[0] + p.size[0] / 2] as const;
    const ys = (p: Part) => [p.center[1] - p.size[1] / 2, p.center[1] + p.size[1] / 2] as const;
    const cloth = (parts: Part[]) => parts.filter((p) => p.material?.finish === 'fabric.weave');

    it('draws none by default, and leaves every other part as it was', () => {
      expect(blind({})).toEqual([]);
      const without = windowParts(ID, values(), ctx()).filter((p) => p.role !== 'blind');
      expect(
        windowParts(ID, values({ blind: 'pleated', blindClosed: 0.5 }), ctx()).filter(
          (p) => p.role !== 'blind',
        ),
      ).toEqual(without);
    });

    it.each([1, -1] as const)(
      'clamps a pleated blind on the sash, in front of its face and over its glass (outdoors at %i z)',
      (outside) => {
        const hole = ctx(outside);
        const parts = blind({ blind: 'pleated', blindClosed: 0.95 }, hole);
        const pane = found(glassOf({}, hole)[0]);
        const room = (z: number) => z * outside;
        expect(parts.some(turned)).toBe(true);
        for (const p of parts) {
          expect(Math.max(...worldZ(p).map(room))).toBeLessThanOrEqual(sashFace(outside) + 1e-9);
          expect(Math.min(...worldZ(p).map(room))).toBeGreaterThan(sashFace(outside) - 0.02);
          expect(worldX(p)[0]).toBeGreaterThanOrEqual(across(pane)[0] - 0.005 - 1e-9);
          expect(worldX(p)[1]).toBeLessThanOrEqual(across(pane)[1] + 0.005 + 1e-9);
        }
      },
    );

    it('closes a pleated blind from the top of the glass to its bottom, in folds of about 2 cm', () => {
      const pane = found(glassOf()[0]);
      const [low, high] = ys(pane);
      const height = high - low;
      const middle = (p: Part) => p.center[1];
      const fabric = (closed: number) => cloth(blind({ blind: 'pleated', blindClosed: closed }));
      const rails = (closed: number) =>
        blind({ blind: 'pleated', blindClosed: closed }).filter((p) => p.size[1] === 0.02);
      expect(fabric(0)).toEqual([]);
      expect(rails(0)).toHaveLength(2);
      expect(middle(found(rails(0)[0]))).toBeCloseTo(high, 9);
      expect(ys(found(rails(0)[1]))[1]).toBeCloseTo(ys(found(rails(0)[0]))[0], 9);
      expect(middle(found(rails(1)[1]))).toBeCloseTo(low, 9);
      const half = found(fabric(0.5)[0]);
      expect(half.shape).toBe('extrude');
      expect(half.size[1]).toBeCloseTo(0.5 * (height - 0.02), 9);
      expect(ys(half)[1]).toBeCloseTo(high - 0.01, 9);
      const profile = half.shape === 'extrude' ? half.profile : [];
      const folds = (profile.length / 2 - 1) / 2;
      expect(half.size[1] / folds).toBeGreaterThan(0.015);
      expect(half.size[1] / folds).toBeLessThan(0.025);
      expect(half.material).toMatchObject({ transparent: true, opacity: 0.85 });
      expect(half.color).toBe(values().blindColor);
      const cords = blind({ blind: 'pleated', blindClosed: 0.5 }).filter(
        (p) => p.size[0] === 0.003,
      );
      expect(cords.map((p) => p.center[0])).toEqual([
        expect.closeTo(across(pane)[0] - 0.005 + 0.09, 9),
        expect.closeTo(across(pane)[1] + 0.005 - 0.09, 9),
      ]);
    });

    it('turns the pleats across the sash whichever side is outdoors', () => {
      for (const outside of [1, -1] as const) {
        const fabric = found(cloth(blind({ blind: 'pleated', blindClosed: 1 }, ctx(outside)))[0]);
        expect(fabric.rotationY).toBeCloseTo(Math.PI / 2, 9);
        const pane = found(glassOf({}, ctx(outside))[0]);
        expect(Math.sign(fabric.center[2] - pane.center[2])).toBe(-outside);
      }
    });

    it('rolls a roller blind down from a cassette on the sash, in front of its face', () => {
      const parts = (closed: number) => blind({ blind: 'roller', blindClosed: closed });
      expect(cloth(parts(0))).toEqual([]);
      expect(parts(0)).toHaveLength(2);
      const sheet = found(cloth(parts(1))[0]);
      const sash = of(windowParts(ID, values(), ctx()), 'sash');
      const [sashLow, sashHigh] = [
        Math.min(...sash.map((p) => ys(p)[0])),
        Math.max(...sash.map((p) => ys(p)[1])),
      ];
      expect(ys(sheet)[1]).toBeCloseTo(sashHigh - 0.045, 9);
      expect(ys(sheet)[0]).toBeCloseTo(sashLow + 0.02, 9);
      expect(zs(sheet)[1]).toBeLessThan(sashFace(1));
      expect(sheet.material).toMatchObject({ transparent: true, opacity: 0.95 });
      const handle = of(windowParts(ID, values(), ctx()), 'handle');
      for (const h of handle)
        expect(across(h)[1] < across(sheet)[0] || across(h)[0] > across(sheet)[1]).toBe(true);
    });

    it('gives each sash its own blind', () => {
      const two = { ...ctx(), width: 1.6 };
      const parts = of(
        windowParts(ID, values({ sashes: 2, blind: 'roller', blindClosed: 0.5 }), two),
        'blind',
      );
      expect(cloth(parts)).toHaveLength(2);
      expect(
        cloth(parts)
          .map((p) => Math.sign(p.center[0]))
          .sort(),
      ).toEqual([-1, 1]);
    });
  });
});
