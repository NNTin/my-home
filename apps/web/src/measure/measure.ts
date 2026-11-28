export type Point = readonly [x: number, y: number, z: number];

export type Measurement = readonly Point[];

export const NO_MEASUREMENT: Measurement = [];

export const withPoint = (m: Measurement, p: Point): Measurement =>
  m.length === 1 ? [m[0]!, p] : [p];

export const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function metres(value: number): string {
  const text = (Math.round(value * 100) / 100).toFixed(2);
  return `${text === '-0.00' ? '0.00' : text.replace('-', '−')} m`;
}

export const AXES = [
  { axis: 'x', toward: 'east' },
  { axis: 'y', toward: 'up' },
  { axis: 'z', toward: 'south' },
] as const;

export function status(m: Measurement, missed: boolean): string {
  if (missed) return 'Nothing of the model there: pick a surface.';
  if (m.length === 0) return 'Pick the first point.';
  if (m.length === 1) return 'Pick the second point.';
  return `Distance ${metres(distance(m[0]!, m[1]!))}.`;
}
