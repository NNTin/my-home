import { catalog, effectiveParams, furnitureSize } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { luminance, seenLamp } from '../kelvin';
import { pieces } from '../registry';

function downlight(light: string) {
  const type = catalog.get('fixture.downlight');
  const piece = pieces.get('fixture.downlight');
  if (!type || !piece) throw new Error('the downlight is in the catalogue');
  const { values } = effectiveParams(type, { light });
  const size = furnitureSize(values);
  const ctx = { width: size.width, height: size.height, wallDepth: size.depth };
  return { parts: piece.parts(values, ctx), emitters: piece.emits?.(values, ctx) ?? [] };
}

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

  it('has a lens that glows in the colour of its light, and casts no shadow', () => {
    const { parts, emitters } = downlight('warm');
    const lens = parts.find((part) => part.role === 'glass');
    expect(lens?.color).toBe(emitters[0]?.color);
    expect(lens?.material).toMatchObject({ lamp: true, castShadow: false });
    expect(lens?.material?.glow).toBeGreaterThan(1);
    expect(parts.filter((part) => part.material?.lamp)).toEqual([lens]);
  });
});
