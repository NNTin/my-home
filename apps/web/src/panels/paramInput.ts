import { formatCm, parseCm, type ParamSpec } from '@my-home/shared';

export function normalizeHex(text: string): string | undefined {
  const match = /^\s*#([0-9a-f]{3}|[0-9a-f]{6})\s*$/i.exec(text);
  if (!match) return undefined;
  const hex = match[1]!.toLowerCase();
  return `#${hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex}`;
}

type LengthSpec = Extract<ParamSpec, { type: 'length' }>;

export const cmText = (metres: number) => (metres * 100).toFixed(1);

export const rangeText = (spec: { min: number; max: number }) =>
  `${cmText(spec.min)}–${cmText(spec.max)} cm`;

export function lengthInput(spec: LengthSpec, text: string): { value: number } | { error: string } {
  const value = parseCm(text);
  if (value === undefined) return { error: 'Type a length in cm, e.g. 92.5' };
  if (value < spec.min - 1e-9) return { error: `At least ${formatCm(spec.min)}` };
  if (value > spec.max + 1e-9) return { error: `At most ${formatCm(spec.max)}` };
  return { value };
}
