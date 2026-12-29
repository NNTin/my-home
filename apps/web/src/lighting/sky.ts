import { LUMINANCE_WEIGHTS } from '@my-home/shared';
import {
  BackSide,
  BufferAttribute,
  Color,
  Mesh,
  MeshBasicMaterial,
  Scene,
  SphereGeometry,
  Vector3,
} from 'three';
import { rigBackdrop, type LightRig } from './rig';

export const STUDIO_IRRADIANCE = { up: 3.9, side: 2.33 } as const;

const GROUND_ALBEDO = '#6f6c5a';
const DAY_SUN = 1.6;
export const SKY_GLOW = { strength: 0.9, power: 8 } as const;
const HORIZON_BLEND = 0.08;
const STEPS = 48;
const SPHERE = { radius: 10, width: 96, height: 48 } as const;

export interface Sky {
  zenith: Color;
  horizon: Color;
  ground: Color;
  sun: Color;
  toward: Vector3;
  glow: number;
  scale: number;
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const luminance = (c: Color) =>
  c.r * (LUMINANCE_WEIGHTS[0] ?? 0) +
  c.g * (LUMINANCE_WEIGHTS[1] ?? 0) +
  c.b * (LUMINANCE_WEIGHTS[2] ?? 0);

function unscaled(sky: Omit<Sky, 'scale'>, direction: Vector3, into: Color): Color {
  const { y } = direction;
  const above = into.copy(sky.horizon).lerp(sky.zenith, Math.sqrt(Math.max(0, y)));
  const facing = Math.max(0, direction.dot(sky.toward));
  above.add(new Color().copy(sky.sun).multiplyScalar(sky.glow * facing ** SKY_GLOW.power));
  if (y >= 0) return above;
  const t = clamp01(1 + y / HORIZON_BLEND);
  return new Color().copy(sky.ground).lerp(above, t * t * (3 - 2 * t));
}

const directions = (() => {
  const all: { direction: Vector3; solid: number }[] = [];
  for (let i = 0; i < STEPS; i += 1) {
    const theta = ((i + 0.5) / STEPS) * Math.PI;
    for (let j = 0; j < 2 * STEPS; j += 1) {
      const phi = ((j + 0.5) / (2 * STEPS)) * 2 * Math.PI;
      all.push({
        direction: new Vector3(
          Math.sin(theta) * Math.cos(phi),
          Math.cos(theta),
          Math.sin(theta) * Math.sin(phi),
        ),
        solid: Math.sin(theta) * (Math.PI / STEPS) ** 2,
      });
    }
  }
  return all;
})();

export function irradiance(radiance: (direction: Vector3) => Color, normal: Vector3): number {
  return directions.reduce((sum, { direction, solid }) => {
    const cos = direction.dot(normal);
    return cos > 0 ? sum + luminance(radiance(direction)) * cos * solid : sum;
  }, 0);
}

const UP = new Vector3(0, 1, 0);

export function skyOf(rig: LightRig): Sky {
  const { top, bottom } = rigBackdrop(rig, true);
  const sun = new Color(rig.sun.color);
  const toward = new Vector3(...rig.sun.direction).normalize();
  const strength = clamp01(rig.sun.intensity / DAY_SUN);
  const horizon = new Color(bottom);
  const base = {
    zenith: new Color(top),
    horizon,
    ground: sun.clone().multiplyScalar(strength).add(horizon).multiply(new Color(GROUND_ALBEDO)),
    sun,
    toward,
    glow: SKY_GLOW.strength * strength,
  };
  const scratch = new Color();
  const up = irradiance((direction) => unscaled(base, direction, scratch), UP);
  return { ...base, scale: up > 0 ? STUDIO_IRRADIANCE.up / up : 1 };
}

export const skyRadiance = (sky: Sky, direction: Vector3, into = new Color()): Color =>
  unscaled(sky, direction, into).multiplyScalar(sky.scale);

const STEP = 1 / 64;
const step = (value: number) => Math.round(value / STEP);

export function skyKey(sky: Sky): string {
  const colors = [sky.zenith, sky.horizon, sky.ground, sky.sun].flatMap((c) => [c.r, c.g, c.b]);
  const toward = sky.toward.toArray().map((v) => Math.round(v / 0.04));
  return [...colors.map(step), ...toward, step(sky.glow)].join(',');
}

export function skyScene(sky: Sky): Scene {
  const geometry = new SphereGeometry(SPHERE.radius, SPHERE.width, SPHERE.height);
  const positions = geometry.getAttribute('position');
  const colors = new Float32Array(positions.count * 3);
  const direction = new Vector3();
  const color = new Color();
  for (let i = 0; i < positions.count; i += 1) {
    direction.fromBufferAttribute(positions, i).normalize();
    skyRadiance(sky, direction, color).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  const scene = new Scene();
  scene.add(new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, side: BackSide })));
  return scene;
}
