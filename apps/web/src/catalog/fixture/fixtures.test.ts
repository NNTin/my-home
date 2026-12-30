import { catalog, effectiveParams, furnitureSize } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { beamShare } from '../../graphics/roomBounds';
import { luminance, seenLamp } from '../kelvin';
import { pieces } from '../registry';

function built(id: string, overrides: Record<string, string | number>) {
  const type = catalog.get(id);
  const piece = pieces.get(id);
  if (!type || !piece) throw new Error(`${id} is in the catalogue`);
  const { values } = effectiveParams(type, overrides);
  const size = furnitureSize(values);
  const ctx = { width: size.width, height: size.height, wallDepth: size.depth };
  return { parts: piece.parts(values, ctx), emitters: piece.emits?.(values, ctx) ?? [] };
}

const downlight = (light: string) => built('fixture.downlight', { light });

describe('the downlight', () => {
  it.each([
    ['warm', 2700],
    ['neutral', 3500],
    ['daylight', 5000],
  ])(
    'lights %s at %i K as an adapted eye sees it, with a luminous intensity of 65 cd',
    (light, kelvin) => {
      const [emitter] = downlight(light).emitters;
      expect(emitter?.color).toBe(seenLamp(kelvin));
      expect((emitter?.intensity ?? 0) * luminance(seenLamp(kelvin))).toBeCloseTo(65, 9);
    },
  );

  it('shines downward: its 65 cd straight down and to the floor around it, almost nothing on the ceiling', () => {
    const [emitter] = downlight('warm').emitters;
    const { beam } = emitter ?? {};
    expect(beam).toEqual({ inner: Math.PI / 6, outer: (7 * Math.PI) / 18, residual: 0.05 });
    const share = (across: number, below: number) =>
      beamShare(beam, below / Math.hypot(across, below));
    expect(share(0, 2)).toBe(1);
    expect(share(1, 2.1)).toBe(1);
    expect(share(1.5, 2.1)).toBeGreaterThan(0.95);
    expect(share(1, 0.5)).toBeLessThan(0.2);
    for (const across of [0.1, 0.5, 2]) expect(share(across, -0.25)).toBe(0.05);
    expect(share(1, 0)).toBe(0.05);
  });

  it('has a lens that glows in the colour of its light, and casts no shadow', () => {
    const { parts, emitters } = downlight('warm');
    const lens = parts.find((part) => part.role === 'glass');
    expect(lens?.color).toBe(emitters[0]?.color);
    expect(lens?.material).toMatchObject({ lamp: true, castShadow: false });
    expect(lens?.material?.glow).toBeGreaterThan(1);
    expect(parts.filter((part) => part.material?.lamp)).toEqual([lens]);
  });
});

function found<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`${what} is drawn`);
  return value;
}

function piece(id: string, params: Record<string, unknown> = {}) {
  const type = catalog.get(id);
  const drawn = pieces.get(id);
  if (!type || !drawn) throw new Error(`${id} is in the catalogue`);
  const { values } = effectiveParams(type, params);
  const size = furnitureSize(values);
  const ctx = { width: size.width, height: size.height, wallDepth: size.depth };
  return { type, size, parts: drawn.parts(values, ctx), emitters: drawn.emits?.(values, ctx) };
}

describe('the outdoor wall fixtures', () => {
  it.each(['fixture.door-canopy', 'fixture.outdoor-lamp', 'fixture.outdoor-tap'])(
    '%s hangs on a wall and takes no floor space',
    (id) => {
      const { type } = piece(id);
      expect(type.mounting).toBe('wall');
      expect(type.snapping).toEqual({ wall: 'back' });
      expect(type.footprint).toBe('none');
    },
  );

  it('the canopy falls from its rail on the wall to its front, and its panel lets light through', () => {
    const { size, parts } = piece('fixture.door-canopy', { height: 0.3, depth: 1 });
    const rails = parts.filter((part) => part.shape === 'box' && part.role === 'frame');
    const [back, ahead] = [...rails].sort((a, b) => a.center[2] - b.center[2]);
    const wall = found(back, 'the wall rail');
    const front = found(ahead, 'the front rail');
    expect(wall.center[1]).toBeGreaterThan(front.center[1] + 0.2);
    expect(front.center[2]).toBeCloseTo(size.depth / 2 - 0.015, 9);
    const panes = parts.filter((part) => part.role === 'glass');
    expect(panes.length).toBeGreaterThan(3);
    for (const pane of panes) expect(pane.material).toMatchObject({ transparent: true });
    const heights = panes.map((pane) => pane.center[1]);
    expect(heights).toEqual([...heights].sort((a, b) => b - a));
  });

  it('the lamp shows its slots and gives no light', () => {
    const { parts, emitters } = piece('fixture.outdoor-lamp', { slots: 6 });
    expect(parts.filter((part) => part.role === 'detail')).toHaveLength(6);
    expect(emitters ?? []).toEqual([]);
  });

  it('the tap has its hose outlet below the valve, ending at the bottom of the piece', () => {
    const { size, parts } = piece('fixture.outdoor-tap');
    const outlet = found(
      parts.find((part) => part.shape === 'cylinder' && part.rotationX === undefined),
      'the outlet',
    );
    expect(outlet.center[1] - outlet.size[1] / 2).toBeCloseTo(0, 9);
    expect(outlet.center[1] + outlet.size[1] / 2).toBeLessThan(size.height);
  });

  it('the knob shows its dot in front of its face, never in the same plane', () => {
    const { size, parts } = piece('fixture.outdoor-tap');
    const [face, dot] = parts
      .filter((part) => part.role === 'detail')
      .sort((a, b) => b.size[0] - a.size[0]);
    const front = (part: { center: number[]; size: number[] }) =>
      (part.center[2] ?? 0) + (part.size[1] ?? 0) / 2;
    expect(front(found(dot, 'the dot'))).toBeGreaterThan(front(found(face, 'the knob')) + 0.001);
    expect(front(found(dot, 'the dot'))).toBeCloseTo(size.depth / 2, 9);
  });
});

describe('the ceiling panel', () => {
  const panel = (overrides: Record<string, string | number> = {}) =>
    built('fixture.ceiling-panel', overrides);

  it.each([
    ['warm', 2700],
    ['neutral', 4000],
    ['daylight', 5000],
  ])('lights %s at %i K, with a luminous intensity of 160 cd', (light, kelvin) => {
    const [emitter] = panel({ light }).emitters;
    expect(emitter?.color).toBe(seenLamp(kelvin));
    expect((emitter?.intensity ?? 0) * luminance(seenLamp(kelvin))).toBeCloseTo(160, 9);
  });

  it('spreads its light wider than a downlight, below the ceiling', () => {
    const [emitter] = panel().emitters;
    const [spot] = downlight('neutral').emitters;
    expect(emitter?.position[1]).toBeLessThan(0);
    expect(emitter?.beam?.outer).toBeGreaterThan(spot?.beam?.outer ?? Infinity);
    expect(emitter?.beam?.inner).toBeGreaterThan(spot?.beam?.inner ?? Infinity);
  });

  it('hangs under the ceiling, its diffuser glowing in the colour of its light', () => {
    const { parts, emitters } = panel();
    for (const part of parts) expect(part.center[1] + part.size[1] / 2).toBeLessThanOrEqual(0);
    const diffuser = parts.find((part) => part.role === 'glass');
    expect(diffuser?.color).toBe(emitters[0]?.color);
    expect(diffuser?.material).toMatchObject({ lamp: true, castShadow: false });
    expect(parts.filter((part) => part.material?.lamp)).toEqual([diffuser]);
  });

  it('is square or round, of its size', () => {
    const shapes = (shape: string) =>
      panel({ shape, diameter: 0.45 }).parts.map((part) => [part.shape, part.size[0]]);
    expect(shapes('square')).toEqual([
      ['box', 0.45],
      ['box', 0.45 - 0.024],
    ]);
    expect(shapes('round').map(([shape]) => shape)).toEqual(['cylinder', 'cylinder']);
  });
});

describe('the smoke detector', () => {
  it('is a round dome under the ceiling, of its diameter, and gives no light', () => {
    const { parts, emitters } = built('fixture.smoke-detector', { diameter: 0.12 });
    expect(emitters).toEqual([]);
    expect(Math.max(...parts.map((part) => part.size[0]))).toBeCloseTo(0.12, 9);
    for (const part of parts) {
      expect(part.shape).toBe('cylinder');
      expect(part.center[1] + part.size[1] / 2).toBeLessThanOrEqual(1e-9);
      expect(part.center[1] - part.size[1] / 2).toBeGreaterThanOrEqual(-0.05 - 1e-9);
    }
  });
});
