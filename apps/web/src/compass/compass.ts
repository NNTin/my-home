import type { Vec2, Vec3 } from '../geom/types';

export const CARDINALS = ['N', 'E', 'S', 'W'] as const;
export type Cardinal = (typeof CARDINALS)[number];

const RAD = Math.PI / 180;

export function normalizeDegrees(deg: number): number {
  const r = ((deg % 360) + 360) % 360;
  return r > 180 ? r - 360 : r;
}

export const directionOf = (bearingDeg: number): Vec2 => [
  Math.sin(bearingDeg * RAD),
  -Math.cos(bearingDeg * RAD),
];

export const azimuthOf = (camera: Vec3, target: Vec3) =>
  Math.atan2(camera[0] - target[0], camera[2] - target[2]);

export const compassRotation = (northBearingDeg: number, azimuthRad: number) =>
  normalizeDegrees(northBearingDeg + azimuthRad / RAD);

export function northUpPosition(camera: Vec3, target: Vec3, northBearingDeg: number): Vec3 {
  const radius = Math.hypot(camera[0] - target[0], camera[2] - target[2]);
  const azimuth = -northBearingDeg * RAD;
  return [
    target[0] + radius * Math.sin(azimuth),
    camera[1],
    target[2] + radius * Math.cos(azimuth),
  ];
}

export interface CompassMarker {
  label: Cardinal;
  position: Vec3;
}

export function compassMarkers(
  footprint: Vec2[],
  groundY: number,
  northBearingDeg: number,
  margin = 3,
): CompassMarker[] {
  if (footprint.length === 0) return [];
  const xs = footprint.map(([x]) => x);
  const zs = footprint.map(([, z]) => z);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const radius =
    Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2 + margin;
  return CARDINALS.map((label, i) => {
    const [dx, dz] = directionOf(northBearingDeg + i * 90);
    return { label, position: [cx + dx * radius, groundY, cz + dz * radius] };
  });
}
