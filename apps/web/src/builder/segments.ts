export const CYLINDER_SEGMENTS = 24;
export const THIN_SEGMENTS = 12;
export const THIN = 0.05;
export const ROUNDED_SEGMENTS = 2;
export const SMALL_ROUNDING = 0.02;

export const segmentsAround = (diameter: number) =>
  diameter <= THIN ? THIN_SEGMENTS : CYLINDER_SEGMENTS;

export const roundingSegments = (radius: number) =>
  radius <= SMALL_ROUNDING ? 1 : ROUNDED_SEGMENTS;
