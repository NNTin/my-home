import { Vector2, Vector3 } from 'three';
import { bakeUniforms, type BakeUniforms } from '../finishes/bakedSurface';
import { interiorUniforms } from '../finishes/surface';
import type { Vec3 } from '../geom/types';
import { INTERIOR_SLOTS } from '../graphics/roomBounds';
import type { InteriorBox } from '../lighting/interiorAmbient';
import type { ProbeRoom } from '../lighting/probe';
import { STUDIO_IRRADIANCE } from '../lighting/sky';

export interface BakedEyeUniforms {
  bakeEyeAt: { value: Vector3 };
  bakeEyeRoom: { value: Vector2 };
  bakeEyeWeight: { value: Vector2 };
  bakeEyeAmbient: { value: Vector2 };
}

export const bakedEyeUniforms: BakedEyeUniforms = {
  bakeEyeAt: { value: new Vector3() },
  bakeEyeRoom: { value: new Vector2() },
  bakeEyeWeight: { value: new Vector2() },
  bakeEyeAmbient: { value: new Vector2() },
};

export type BakedEye = BakedEyeUniforms &
  Pick<BakeUniforms, 'bakeVolume' | 'bakeVolumeSize' | 'bakeSlab' | 'bakeIntensity' | 'bakeSky'> &
  Pick<typeof interiorUniforms, 'interiorMin' | 'interiorMax'>;

export const bakedEye: BakedEye = {
  ...bakedEyeUniforms,
  bakeVolume: bakeUniforms.bakeVolume,
  bakeVolumeSize: bakeUniforms.bakeVolumeSize,
  bakeSlab: bakeUniforms.bakeSlab,
  bakeIntensity: bakeUniforms.bakeIntensity,
  bakeSky: bakeUniforms.bakeSky,
  interiorMin: interiorUniforms.interiorMin,
  interiorMax: interiorUniforms.interiorMax,
};

export function showBakedEye(
  near: readonly ProbeRoom[],
  boxes: readonly InteriorBox[],
  ambient: readonly number[],
  at: Vec3,
  u: BakedEyeUniforms = bakedEyeUniforms,
): void {
  u.bakeEyeWeight.value.set(0, 0);
  u.bakeEyeAmbient.value.set(0, 0);
  u.bakeEyeAt.value.set(...at);
  near.forEach(({ room, weight }, slot) => {
    const box = boxes.findIndex(({ id }) => id === room.id);
    if (box < 0) return;
    u.bakeEyeRoom.value.setComponent(slot, box);
    u.bakeEyeWeight.value.setComponent(slot, weight);
    u.bakeEyeAmbient.value.setComponent(slot, (ambient[box] ?? 0) * STUDIO_IRRADIANCE.side);
  });
}

export const keyNumber = (n: number): string => (n === 0 ? '0' : n.toPrecision(4));

const fixed = (values: number[]) => values.map(keyNumber).join(':');

export function bakedEyeKey(eye: BakedEye): string {
  const { x, y } = eye.bakeEyeWeight.value;
  if (x + y <= 0) return '';
  const at = eye.bakeEyeAt.value.toArray().map((n) => n.toFixed(3));
  const room = eye.bakeEyeRoom.value.toArray().join(':');
  const ambient = fixed(eye.bakeEyeAmbient.value.toArray());
  const volume = eye.bakeVolume.value?.id ?? -1;
  const light = `${volume},${keyNumber(eye.bakeIntensity.value)},${fixed(eye.bakeSky.value.toArray())}`;
  return `${x.toFixed(3)},${y.toFixed(3)},${room},${ambient},${at.join(':')},${light}`;
}

export function bakedMeanLuminance(irradiance: readonly [number, number, number]): number {
  return (0.2126 * irradiance[0] + 0.7152 * irradiance[1] + 0.0722 * irradiance[2]) / Math.PI;
}

export const BAKED_EYE_PARS = `
  uniform highp sampler3D bakeVolume;
  uniform vec3 bakeVolumeSize;
  uniform vec4 bakeSlab[${INTERIOR_SLOTS}];
  uniform float bakeIntensity;
  uniform vec3 bakeSky;
  uniform vec3 interiorMin[${INTERIOR_SLOTS}];
  uniform vec3 interiorMax[${INTERIOR_SLOTS}];
  uniform vec3 bakeEyeAt;
  uniform vec2 bakeEyeRoom;
  uniform vec2 bakeEyeWeight;
  uniform vec2 bakeEyeAmbient;
  float bakedDc(vec3 node, float quarter) {
    return max(texture(bakeVolume, (node + vec3(quarter * bakeVolumeSize.x / 4.0, 0.0, 0.0)) / bakeVolumeSize).x, 0.0);
  }
  float bakedStops(float room, float ambient) {
    int i = int(room + 0.5);
    vec3 low = interiorMin[i];
    vec4 slab = bakeSlab[i];
    vec3 node = clamp((bakeEyeAt - low) / (interiorMax[i] - low) * (slab.yzw - 1.0), vec3(0.0), slab.yzw - 1.0) + 0.5;
    node.y += slab.x;
    vec3 lamps = vec3(bakedDc(node, 0.0), bakedDc(node, 1.0), bakedDc(node, 2.0));
    vec3 irradiance = lamps * bakeIntensity + bakedDc(node, 3.0) * bakeSky + ambient;
    return log2(max(dot(irradiance, vec3(0.2126, 0.7152, 0.0722)) / ${Math.PI}, 1e-6));
  }`;
