import { toXr, type PlanTransform } from './frame';
import type { LocateMap } from './map';

const COLOURS = {
  high: [0.3, 1, 0.55],
  mid: [0.35, 0.75, 1],
  low: [1, 0.75, 0.25],
} as const;

export function button(parent: HTMLElement, text: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  element.addEventListener('click', onClick);
  parent.append(element);
  return element;
}

export function mapLines(map: LocateMap, t: PlanTransform, floorY: number): number[] {
  const lines: number[] = [];
  const push = (x: number, y: number, z: number, c: readonly [number, number, number]) => {
    const p = toXr(t, x, y, z);
    lines.push(p.x, p.y, p.z, c[0], c[1], c[2]);
  };
  for (const s of map.segments) {
    const c = s.weight >= 1 ? COLOURS.high : s.weight >= 0.8 ? COLOURS.mid : COLOURS.low;
    for (const y of [floorY, floorY + 2]) {
      push(s.ax, y, s.az, c);
      push(s.bx, y, s.bz, c);
    }
    for (const [x, z] of [
      [s.ax, s.az],
      [s.bx, s.bz],
    ] as const) {
      push(x, floorY, z, c);
      push(x, floorY + 2, z, c);
    }
  }
  return lines;
}
