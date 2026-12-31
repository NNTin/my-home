import { Data3DTexture, Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { InteriorBox } from '../lighting/interiorAmbient';
import type { LampRoom } from '../lighting/lamps';
import { STUDIO_IRRADIANCE } from '../lighting/sky';
import { ADAPT_KEY, adaptationKey, adaptedStops, meanLuminance } from './adaptation';
import {
  bakedEye,
  bakedEyeKey,
  bakedMeanLuminance,
  showBakedEye,
  type BakedEye,
  type BakedEyeUniforms,
} from './bakedEye';
import { probeUniforms } from '../finishes/surface';

const box = (id: string): InteriorBox => ({ id, min: [0, 0, 0], max: [1, 2.5, 1] });
const room = (id: string): LampRoom => ({
  id,
  levelId: 'souterrain',
  outline: [],
  floor: 0,
  ceiling: 2.5,
});

const fresh = (): BakedEyeUniforms => ({
  bakeEyeAt: { value: new Vector3() },
  bakeEyeRoom: { value: new Vector2() },
  bakeEyeWeight: { value: new Vector2() },
  bakeEyeAmbient: { value: new Vector2() },
});

describe('the baked light at the eye', () => {
  it('is the mean radiance the irradiance DC stands for, as the probe measures it', () => {
    const radiance = 0.2;
    const fromProbe = meanLuminance([
      radiance / 0.282095,
      radiance / 0.282095,
      radiance / 0.282095,
    ]);
    const fromBake = bakedMeanLuminance([
      Math.PI * radiance,
      Math.PI * radiance,
      Math.PI * radiance,
    ]);
    expect(fromBake).toBeCloseTo(fromProbe, 6);
    const dc = (m: number) => [m / 0.282095, m / 0.282095, m / 0.282095] as const;
    expect(adaptedStops([{ dc: dc(fromBake), weight: 1 }], ADAPT_KEY)).toBeCloseTo(
      adaptedStops([{ dc: dc(radiance), weight: 1 }], ADAPT_KEY),
      6,
    );
  });

  it("takes the eye's rooms by their interior slots, weighted as the probe weighs them", () => {
    const u = fresh();
    const boxes = [box('hall'), box('kitchen'), box('corridor')];
    showBakedEye(
      [
        { room: room('kitchen'), weight: 1 },
        { room: room('corridor'), weight: 0.3 },
      ],
      boxes,
      [0.1, 0.2, 0.4],
      [1, 1.6, 2],
      u,
    );
    expect(u.bakeEyeRoom.value.toArray()).toEqual([1, 2]);
    expect(u.bakeEyeWeight.value.toArray()).toEqual([1, 0.3]);
    expect(u.bakeEyeAmbient.value.x).toBeCloseTo(0.2 * STUDIO_IRRADIANCE.side, 9);
    expect(u.bakeEyeAmbient.value.y).toBeCloseTo(0.4 * STUDIO_IRRADIANCE.side, 9);
    expect(u.bakeEyeAt.value.toArray()).toEqual([1, 1.6, 2]);
  });

  it('weighs nothing outside the rooms, or for a room without a slot', () => {
    const u = fresh();
    showBakedEye([{ room: room('kitchen'), weight: 1 }], [box('kitchen')], [0.2], [0, 0, 0], u);
    showBakedEye([{ room: room('attic'), weight: 1 }], [box('kitchen')], [0.2], [0, 0, 0], u);
    expect(u.bakeEyeWeight.value.toArray()).toEqual([0, 0]);
    showBakedEye([], [box('kitchen')], [0.2], [0, 0, 0], u);
    expect(u.bakeEyeWeight.value.toArray()).toEqual([0, 0]);
  });

  it('changes its key with the position, the bake and the light, so the eye follows them', () => {
    const eye: BakedEye = { ...bakedEye, ...fresh() };
    expect(bakedEyeKey(eye)).toBe('');
    showBakedEye([{ room: room('kitchen'), weight: 1 }], [box('kitchen')], [0.2], [1, 1.6, 2], eye);
    const here = bakedEyeKey(eye);
    expect(here).not.toBe('');
    showBakedEye(
      [{ room: room('kitchen'), weight: 1 }],
      [box('kitchen')],
      [0.2],
      [1.5, 1.6, 2],
      eye,
    );
    const there = bakedEyeKey(eye);
    expect(there).not.toBe(here);
    const volume = new Data3DTexture(new Uint16Array(4), 1, 1, 1);
    const shown = { ...eye, bakeVolume: { value: volume } };
    expect(bakedEyeKey(shown)).not.toBe(there);
    expect(bakedEyeKey({ ...eye, bakeIntensity: { value: 2 } })).not.toBe(there);
    volume.dispose();
  });

  it('is left out of the key while the probe weighs the rooms', () => {
    const eye: BakedEye = { ...bakedEye, ...fresh() };
    showBakedEye([{ room: room('kitchen'), weight: 1 }], [box('kitchen')], [0.2], [1, 1.6, 2], eye);
    const probe = { ...probeUniforms, probeWeight: { value: new Vector2(1, 0) } };
    const moved = { ...eye, bakeEyeAt: { value: new Vector3(3, 1.6, 2) } };
    expect(adaptationKey(probe, 1, eye)).toBe(adaptationKey(probe, 1, moved));
    const none = { ...probeUniforms, probeWeight: { value: new Vector2(0, 0) } };
    expect(adaptationKey(none, 1, eye)).not.toBe(adaptationKey(none, 1, moved));
  });
});
