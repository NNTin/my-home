import { catalog, effectiveParams, furnitureSize } from '@my-home/shared';
import { assert, describe, expect, it } from 'vitest';
import { pieces } from '../registry';
import type { Part } from '../types';

function draw(id: string, overrides: Record<string, unknown> = {}): Part[] {
  const type = catalog.get(id);
  const piece = pieces.get(id);
  assert(type && piece);
  const { values } = effectiveParams(type, overrides);
  const size = furnitureSize(values);
  return piece.parts(values, { width: size.width, height: size.height, wallDepth: size.depth });
}

const xs = (parts: Part[]) =>
  parts.map((p) => Math.round(p.center[0] * 1e6) / 1e6 + 0).sort((a, b) => a - b);
const mirrored = (parts: Part[]) =>
  xs(parts.map((p) => ({ ...p, center: [-p.center[0], p.center[1], p.center[2]] })));

describe('the corner sofa', () => {
  it('stands the pulled-out bed on two legs of its own, and only then', () => {
    const closed = draw('furniture.corner-sofa');
    const open = draw('furniture.corner-sofa', { pullOut: 1 });
    expect(open.length - closed.length).toBe(3);
    const front = Math.max(...open.map((p) => p.center[2] + p.size[2] / 2));
    expect(front).toBeCloseTo(1.75 / 2);
  });

  it('mirrors itself for a chaise on the right', () => {
    const left = draw('furniture.corner-sofa', { pullOut: 1 });
    const right = draw('furniture.corner-sofa', { pullOut: 1, chaise: 'right' });
    expect(xs(right)).toEqual(mirrored(left));
  });
});

describe('the TV lowboard', () => {
  it('centres its handle on the flap and mirrors the open bay', () => {
    const left = draw('furniture.tv-lowboard');
    const flap = left.find((p) => p.role === 'leaf');
    const handle = left.find((p) => p.role === 'handle');
    assert(flap && handle);
    expect(handle.center[0]).toBeCloseTo(flap.center[0]);
    expect(flap.center[0]).toBeGreaterThan(0);
    expect(xs(draw('furniture.tv-lowboard', { baySide: 'right' }))).toEqual(mirrored(left));
  });
});

describe('the display cabinet', () => {
  it.each([
    ['glazed-upper', 2, 1],
    ['glazed-lower', 1, -1],
    ['glazed-left', 1, 0],
    ['glazed-right', 1, 0],
  ] as const)('lights the %s display layout', (layout, panes, relativeHeight) => {
    const type = catalog.get('furniture.display-cabinet');
    const piece = pieces.get('furniture.display-cabinet');
    assert(type && piece);
    const { values } = effectiveParams(type, {
      layout,
      height: 2,
      lightColor: '#f0e2b9',
    });
    const parts = draw('furniture.display-cabinet', values);
    const glass = parts.filter((part) => part.role === 'glass');
    expect(glass).toHaveLength(panes);
    const [pane] = glass;
    assert(pane);
    expect(Math.sign(pane.center[1] - 1)).toBe(relativeHeight);
    expect(parts.some((part) => part.color === '#f0e2b9' && part.material?.glow)).toBe(true);
    expect(piece.emits?.(values, { width: 1, height: 2, wallDepth: 0.3 })).toEqual([
      expect.objectContaining({ color: '#f0e2b9' }),
    ]);
  });
});

describe('the display cabinet with its glazed column on the right', () => {
  it('mirrors the glazed-left one, with the handle at the top of its door', () => {
    const oak = { height: 1.15, color: '#a78660' };
    const left = draw('furniture.display-cabinet', { ...oak, layout: 'glazed-left' });
    const right = draw('furniture.display-cabinet', { ...oak, layout: 'glazed-right' });
    const [pane] = right.filter((p) => p.role === 'glass');
    const leaf = right.find((p) => p.role === 'leaf' && p.color === oak.color);
    const handle = right.find((p) => p.role === 'handle');
    const low = left.find((p) => p.role === 'handle');
    assert(pane && leaf && handle && low);
    expect(pane.center[0]).toBeGreaterThan(0);
    expect(leaf.center[0]).toBeLessThan(0);
    expect(handle.center[0]).toBeCloseTo(leaf.center[0]);
    expect(handle.center[1]).toBeCloseTo(1.15 - low.center[1]);
    expect(right).toHaveLength(left.length);
  });

  it.each(['glazed-upper', 'glazed-lower', 'glazed-right', 'glazed-open', 'glazed-doors'])(
    'draws no light strip and emits nothing when the %s one has no shelf lights',
    (layout) => {
      const type = catalog.get('furniture.display-cabinet');
      const piece = pieces.get('furniture.display-cabinet');
      assert(type && piece);
      const { values } = effectiveParams(type, { layout, light: 'off' });
      const lit = draw('furniture.display-cabinet', { layout });
      const dark = draw('furniture.display-cabinet', values);
      expect(lit.some((part) => part.material?.glow)).toBe(true);
      expect(dark.some((part) => part.material?.glow)).toBe(false);
      expect(dark.filter((p) => p.role === 'glass')).toHaveLength(
        lit.filter((p) => p.role === 'glass').length,
      );
      expect(piece.emits?.(values, { width: 1, height: 2, wallDepth: 0.3 })).toEqual([]);
    },
  );
});

describe('the display cabinet as a bookcase with two doors', () => {
  const size = { width: 0.8, height: 2.02, depth: 0.3 };
  const white = '#f1f0eb';

  it('has glass over a panel in each door, the joint at 0.48 of the height, and a knob on each', () => {
    const parts = draw('furniture.display-cabinet', { ...size, layout: 'glazed-doors' });
    const panes = parts.filter((p) => p.role === 'glass');
    const panels = parts.filter((p) => p.role === 'leaf' && p.rotationY !== 0 && p.size[1] > 0.5);
    const knobs = parts.filter((p) => p.role === 'handle');
    expect(panes.map((p) => Math.sign(p.center[0]))).toEqual([-1, 1]);
    expect(panels.map((p) => Math.sign(p.center[0]))).toEqual([-1, 1]);
    for (const panel of panels)
      expect(panel.center[1] + panel.size[1] / 2).toBeCloseTo(0.48 * 2.02, 2);
    for (const pane of panes) {
      expect(pane.center[1] - pane.size[1] / 2).toBeGreaterThan(0.48 * 2.02);
      expect(pane.center[1] + pane.size[1] / 2).toBeLessThan(2.02);
    }
    expect(knobs).toHaveLength(2);
    for (const knob of knobs) {
      expect(Math.abs(knob.center[0])).toBeLessThan(0.05);
      expect(knob.center[1]).toBeLessThan(0.48 * 2.02);
      expect(knob.center[2] + knob.size[2] / 2).toBeLessThanOrEqual(size.depth / 2 + 0.03);
    }
    expect(
      parts.filter((p) => p.role === 'board' && p.size[1] < 0.03 && p.center[1] > 1),
    ).toHaveLength(2 * 2);
  });

  it('frames its glass in the cabinet colour when asked, and dark otherwise, in every layout', () => {
    const rails = (overrides: Record<string, unknown>) =>
      draw('furniture.display-cabinet', { ...size, ...overrides })
        .filter((p) => p.role === 'leaf' && p.rotationY === 0)
        .map((p) => p.color);
    for (const layout of ['glazed-doors', 'glazed-upper', 'glazed-left', 'glazed-open']) {
      const dark = rails({ layout });
      const body = rails({ layout, frames: 'body' });
      expect(dark.length).toBeGreaterThanOrEqual(4);
      expect(new Set(dark)).toEqual(new Set(['#282725']));
      expect(new Set(body)).toEqual(new Set([white]));
    }
  });
});

describe('the nesting coffee tables', () => {
  it('marks the square table, and only it, as the loose piece', () => {
    const parts = draw('furniture.coffee-table-pair');
    const loose = parts.filter((p) => p.loose);
    expect(loose.length).toBeGreaterThan(0);
    const glassAt = (list: Part[]) => list.find((p) => p.role === 'glass')?.center[1];
    expect(glassAt(loose)).toBeCloseTo(0.437);
    expect(glassAt(parts.filter((p) => !p.loose))).toBeCloseTo(0.377);
  });

  it('moves the loose parts with the offset and leaves the long table', () => {
    const before = draw('furniture.coffee-table-pair');
    const after = draw('furniture.coffee-table-pair', { sideX: 0.2, sideZ: 0.5 });
    expect(after.filter((p) => !p.loose)).toEqual(before.filter((p) => !p.loose));
    const shift = (parts: Part[]) => parts.filter((p) => p.loose).map((p) => p.center);
    const original = shift(before);
    shift(after).forEach((c, i) => {
      const start = original[i];
      assert(start);
      expect(c[0] - start[0]).toBeCloseTo(1);
      expect(c[2] - start[2]).toBeCloseTo(0.5);
    });
  });

  it('keeps the glass after the frames', () => {
    const roles = draw('furniture.coffee-table-pair').map((p) => p.role);
    expect(roles.slice(roles.indexOf('glass')).every((r) => r === 'glass')).toBe(true);
  });
});
