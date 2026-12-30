import { defaultParams, isPlacedKind, type CatalogType, type ParamValues } from '@my-home/shared';
import { previewContext } from '../../catalog-page/preview';
import type { PieceContext } from '../../catalog/types';

export interface PieceCase {
  name: string;
  values: ParamValues;
  ctx: PieceContext;
}

type Value = string | number | object | undefined;

interface Axis {
  key: string;
  hole: boolean;
  ends: Value[];
  between(random: () => number): Value;
}

export const HOLE = {
  width: [0.4, 3],
  height: [0.4, 2.6],
  wallDepth: [0.05, 0.6],
  sill: [0, 1.5],
  headroom: [0, 1.5],
  stepReach: [0.1, 0.6],
  stepRise: [0, 0.5],
  pier: [0, 1],
} as const;

export const CORNERS = 256;
export const RANDOM = 64;

export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedOf(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}

const stepped = (min: number, max: number, step: number, r: number) =>
  Math.min(max, min + Math.round(((max - min) * r) / step) * step);

const pick = <T>(options: readonly T[], r: number): T =>
  options[Math.min(options.length - 1, Math.floor(r * options.length))]!;

const metres = (key: string, [min, max]: readonly [number, number]): Axis => ({
  key,
  hole: true,
  ends: [min, max],
  between: (random) => stepped(min, max, 0.001, random()),
});

function axesOf(type: CatalogType): Axis[] {
  const axes: Axis[] = [];
  for (const [key, spec] of Object.entries(type.params)) {
    const axis = (ends: Value[], between: Axis['between']) =>
      axes.push({ key, hole: false, ends, between });
    switch (spec.type) {
      case 'length':
        if (spec.min < spec.max)
          axis([spec.min, spec.max], (random) => stepped(spec.min, spec.max, spec.step, random()));
        break;
      case 'count':
        if (spec.min < spec.max)
          axis([spec.min, spec.max], (random) => stepped(spec.min, spec.max, 1, random()));
        break;
      case 'angle':
      case 'factor':
        if (spec.min < spec.max)
          axis([spec.min, spec.max], (random) => stepped(spec.min, spec.max, spec.step, random()));
        break;
      case 'fraction':
        axis([0, 1], (random) => stepped(0, 1, spec.step, random()));
        break;
      case 'choice': {
        const options = spec.options.map((o) => o.value);
        axis(options, (random) => pick(options, random()));
        break;
      }
      case 'color':
      case 'number':
        break;
    }
  }
  if (isPlacedKind(type)) return axes;
  axes.push(metres('width', HOLE.width), metres('height', HOLE.height));
  if (type.placement !== 'wall') return axes;
  const sides: Value[] = [1, -1, undefined];
  const [ground, high] = HOLE.sill;
  axes.push(
    metres('wallDepth', HOLE.wallDepth),
    {
      key: 'sill',
      hole: true,
      ends: [ground, high, undefined],
      between: (random) => (random() < 0.15 ? undefined : stepped(ground, high, 0.001, random())),
    },
    {
      key: 'outside',
      hole: true,
      ends: sides,
      between: (random) => pick(sides, random()),
    },
  );
  const [low, tall] = HOLE.headroom;
  axes.push({
    key: 'headroom',
    hole: true,
    ends: [undefined, low, tall],
    between: (random) => (random() < 0.25 ? undefined : stepped(low, tall, 0.001, random())),
  });
  const [near, deep] = HOLE.stepReach;
  const [flat, risen] = HOLE.stepRise;
  axes.push({
    key: 'ceilingStep',
    hole: true,
    ends: [undefined, { reach: near, rise: risen }, { reach: deep, rise: flat }],
    between: (random) =>
      random() < 0.5
        ? undefined
        : {
            reach: stepped(near, deep, 0.001, random()),
            rise: stepped(flat, risen, 0.001, random()),
          },
  });
  const [tight, wide] = HOLE.pier;
  axes.push({
    key: 'pier',
    hole: true,
    ends: [undefined, { before: tight }, { before: wide, after: tight }],
    between: (random) =>
      random() < 0.5
        ? undefined
        : {
            before: stepped(tight, wide, 0.001, random()),
            after: stepped(tight, wide, 0.001, random()),
          },
  });
  return axes;
}

interface Step {
  reach: number;
  rise: number;
}

function withStep({ ceilingStep, ...ctx }: PieceContext & { ceilingStep?: Step }): PieceContext {
  if (!ceilingStep || ctx.headroom === undefined) return ctx;
  const { reach, rise } = ceilingStep;
  return { ...ctx, ceilingStep: { reach, headroom: ctx.headroom + rise } };
}

function assemble(type: CatalogType, name: string, chosen: Map<Axis, Value>): PieceCase {
  const values = defaultParams(type);
  for (const [axis, value] of chosen) if (!axis.hole) values[axis.key] = value as string | number;
  const ctx: Record<string, Value> = { ...previewContext(type, values) };
  for (const [axis, value] of chosen) {
    if (!axis.hole) continue;
    if (value === undefined) delete ctx[axis.key];
    else ctx[axis.key] = value;
  }
  return { name, values, ctx: withStep(ctx as unknown as PieceContext & { ceilingStep?: Step }) };
}

export function seededCase(type: CatalogType, kind: 'corner' | 'random', seed: number): PieceCase {
  const random = seededRandom(seed);
  const chosen = new Map<Axis, Value>();
  for (const axis of axesOf(type))
    chosen.set(axis, kind === 'corner' ? pick(axis.ends, random()) : axis.between(random));
  return assemble(type, `${kind} seed ${seed}`, chosen);
}

const said = (value: Value) => (typeof value === 'object' ? JSON.stringify(value) : String(value));

export function casesOf(type: CatalogType): PieceCase[] {
  const axes = axesOf(type);
  const cases = [assemble(type, 'default', new Map())];
  for (const axis of axes)
    for (const end of axis.ends)
      cases.push(assemble(type, `${axis.key} = ${said(end)}`, new Map([[axis, end]])));
  const corners = axes.reduce((product, axis) => product * axis.ends.length, 1);
  const base = seedOf(type.id);
  if (corners <= CORNERS) {
    for (let i = 0; i < corners; i++) {
      const chosen = new Map<Axis, Value>();
      let rest = i;
      for (const axis of axes) {
        chosen.set(axis, axis.ends[rest % axis.ends.length]);
        rest = Math.floor(rest / axis.ends.length);
      }
      cases.push(assemble(type, `corner ${i}`, chosen));
    }
  } else {
    for (let i = 0; i < CORNERS; i++) cases.push(seededCase(type, 'corner', base + i));
  }
  for (let i = 0; i < RANDOM; i++) cases.push(seededCase(type, 'random', base + CORNERS + i));
  return cases;
}
