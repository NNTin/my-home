import type { Vec3 } from '../geom/types';

let centre: Vec3 | undefined;

export function setViewCentre(next: Vec3 | undefined): void {
  centre = next;
}

export const viewCentre = (): Vec3 | undefined => centre;
