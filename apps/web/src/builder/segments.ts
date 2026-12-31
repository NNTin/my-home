export const CYLINDER_SEGMENTS = 24;
export const THIN_SEGMENTS = 12;
export const THIN = 0.05;
export const ROUNDED_SEGMENTS = 2;
export const SMALL_ROUNDING = 0.02;

export const segmentsAround = (diameter: number) =>
  diameter <= THIN ? THIN_SEGMENTS : CYLINDER_SEGMENTS;

export const roundingSegments = (radius: number) =>
  radius <= SMALL_ROUNDING ? 1 : ROUNDED_SEGMENTS;

export const FAR_ERROR = 0.005;
export const MIN_FAR_SEGMENTS = 6;

export const roundError = (radius: number, segments: number) =>
  radius * (1 - Math.cos(Math.PI / segments));

export function farSegments(radius: number, near: number): number {
  if (!(radius > FAR_ERROR)) return Math.min(near, MIN_FAR_SEGMENTS);
  const fit = Math.ceil(Math.PI / Math.acos(1 - FAR_ERROR / radius));
  return Math.min(near, Math.max(MIN_FAR_SEGMENTS, fit));
}
