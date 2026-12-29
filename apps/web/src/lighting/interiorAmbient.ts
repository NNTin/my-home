import type { GraphicsChoice } from '@my-home/shared';
import type { Vec3 } from '../geom/types';
import { INTERIOR_SLOTS } from '../graphics/roomBounds';
import type { LampRoom } from './lamps';
import { daylitEnvironment, type LightRig } from './rig';

export type NightAmbient = GraphicsChoice['nightAmbient'];

export const NIGHT_AMBIENT: Record<NightAmbient, number> = { readable: 1, subtle: 0.4, off: 0 };

export const UNLIT_SHARE = 0.5;

export interface InteriorBox {
  id: string;
  min: Vec3;
  max: Vec3;
}

const volume = ({ min, max }: InteriorBox) =>
  (max[0] - min[0]) * (max[1] - min[1]) * (max[2] - min[2]);

export function interiorBoxes(rooms: readonly LampRoom[]): InteriorBox[] {
  return rooms
    .map(({ id, outline, floor, ceiling }) => {
      const xs = outline.map(([x]) => x);
      const zs = outline.map(([, z]) => z);
      const min: Vec3 = [Math.min(...xs), floor, Math.min(...zs)];
      const max: Vec3 = [Math.max(...xs), ceiling, Math.max(...zs)];
      return { id, min, max };
    })
    .sort((a, b) => volume(a) - volume(b) || a.id.localeCompare(b.id))
    .slice(0, INTERIOR_SLOTS);
}

export interface InteriorLight {
  rig: Pick<LightRig, 'environment' | 'interior' | 'skyLight'>;
  ambient: NightAmbient;
  lit: ReadonlySet<string>;
  fill: number;
}

export const interiorAmbient = (
  rig: InteriorLight['rig'],
  ambient: NightAmbient,
  lit: boolean,
): number =>
  daylitEnvironment(rig) * rig.interior * NIGHT_AMBIENT[ambient] * (lit ? 1 : UNLIT_SHARE);

export function interiorScales(
  boxes: readonly InteriorBox[],
  { rig, ambient, lit, fill }: InteriorLight,
): number[] {
  return boxes.map(({ id }) => (fill > 0 ? interiorAmbient(rig, ambient, lit.has(id)) / fill : 0));
}
