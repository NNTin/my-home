import { UsageError } from '../../my-home-environments/src/exit';

export interface Crop {
  readonly w: number;
  readonly h: number;
  readonly x: number;
  readonly y: number;
}

export function cropOf(text: string): Crop {
  const match = /^([0-9]+)x([0-9]+)\+([0-9]+)\+([0-9]+)$/.exec(text);
  if (!match) throw new UsageError('--crop must look like 800x600+100+200');
  return { w: Number(match[1]), h: Number(match[2]), x: Number(match[3]), y: Number(match[4]) };
}

export function positive(option: string, text: string, what: string): number {
  if (!/^[1-9][0-9]*$/.test(text))
    throw new UsageError(`${option} must be a positive integer${what}`);
  return Number(text);
}

export interface GridInput {
  readonly input: string;
  readonly output: string;
  readonly step: number;
  readonly zoom: number;
  readonly crop: string | null;
  readonly width: number;
  readonly height: number;
  readonly originX: number;
  readonly originY: number;
  readonly font: string | null;
}

export function gridArgs(grid: GridInput): string[] {
  const { width: w, height: h, step, zoom: z } = grid;
  const scale = (value: number) => Math.trunc((value * z) / 100);
  const point = Math.max(Math.trunc(Math.max(w, h) / 60), 14);
  const draw: string[] = [];
  for (let x = 0; x <= w; x += step) {
    draw.push(
      '-stroke',
      Math.trunc(x / step) % 5 === 0 ? 'red' : 'yellow',
      '-draw',
      `line ${scale(x)},0 ${scale(x)},${scale(h)}`,
    );
  }
  for (let y = 0; y <= h; y += step) {
    draw.push(
      '-stroke',
      Math.trunc(y / step) % 5 === 0 ? 'red' : 'yellow',
      '-draw',
      `line 0,${scale(y)} ${scale(w)},${scale(y)}`,
    );
  }
  const labels: string[] = [];
  for (let x = 0; x < w; x += step * 5) {
    for (let y = 0; y < h; y += step * 5) {
      labels.push(
        '-draw',
        `text ${scale(x) + 4},${scale(y) + point + 4} '${x + grid.originX},${y + grid.originY}'`,
      );
    }
  }
  return [
    grid.input,
    ...(grid.crop ? ['-crop', grid.crop, '+repage'] : []),
    ...(z === 100 ? [] : ['-resize', `${z}%`]),
    '-fill',
    'none',
    '-strokewidth',
    '1',
    ...draw,
    '-stroke',
    'none',
    '-fill',
    'cyan',
    ...(grid.font ? ['-font', grid.font] : []),
    '-pointsize',
    String(point),
    ...labels,
    grid.output,
  ];
}
