import { UsageError } from '../exit';
import type { Parsed } from '../args';

export const SCREENSHOT_OPTIONS = {
  path: 'value',
  out: 'value',
  viewport: 'value',
  touch: 'flag',
  canvas: 'flag',
  click: 'value',
  'click-if-present': 'value',
  drag: 'value',
  pad: 'value',
  key: 'value',
} as const;

export type Action =
  | { readonly click: string }
  | { readonly clickIfPresent: string }
  | { readonly drag: readonly [number, number] }
  | { readonly pad: readonly [number, number, string] }
  | { readonly key: readonly [string, string] };

export function actionsOf(options: Parsed): Action[] {
  const actions: Action[] = [];
  for (const { name, value } of options.given) {
    const text = value ?? '';
    switch (name) {
      case 'click':
        actions.push({ click: text });
        break;
      case 'click-if-present':
        actions.push({ clickIfPresent: text });
        break;
      case 'drag': {
        const match = /^(-?[0-9]+),(-?[0-9]+)$/.exec(text);
        if (!match) throw new UsageError('--drag must be DX,DY in pixels, e.g. -300,0');
        actions.push({ drag: [Number(match[1]), Number(match[2])] });
        break;
      }
      case 'pad': {
        const match = /^(-?[0-9]+),(-?[0-9]+),([0-9]+(\.[0-9]+)?(m|deg))$/.exec(text);
        if (!match?.[3]) {
          throw new UsageError('--pad must be DX,DY,AMOUNT, e.g. 0,-44,3m or -44,0,90deg');
        }
        actions.push({ pad: [Number(match[1]), Number(match[2]), match[3]] });
        break;
      }
      case 'key': {
        const match = /^([A-Za-z]+),([0-9]+(\.[0-9]+)?(m|deg))$/.exec(text);
        if (!match?.[1] || !match[2])
          throw new UsageError('--key must be KEY,AMOUNT, e.g. w,2m or q,45deg');
        actions.push({ key: [match[1], match[2]] });
        break;
      }
    }
  }
  return actions;
}

export function viewportOf(viewport: string): { width: number; height: number } {
  const match = /^([0-9]+)x([0-9]+)$/.exec(viewport);
  if (!match) throw new UsageError('--viewport must be WxH, e.g. 1440x900');
  return { width: Number(match[1]), height: Number(match[2]) };
}

export function stamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;
}
