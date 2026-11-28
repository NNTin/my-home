import type { DrawItem } from '../builder/drawList';

const round = (value: unknown): unknown => {
  if (typeof value === 'number') {
    const r = Math.round(value * 1e6) / 1e6;
    return Object.is(r, -0) ? 0 : r;
  }
  if (Array.isArray(value)) return value.map(round);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, round(v)]));
  return value;
};

export const goldenJson = (items: readonly DrawItem[]) =>
  `[\n${items.map((item) => `  ${JSON.stringify(round(item))}`).join(',\n')}\n]\n`;
