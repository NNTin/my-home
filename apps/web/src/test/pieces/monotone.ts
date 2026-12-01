import { defaultParams, isPlacedKind, type CatalogType } from '@my-home/shared';
import { previewContext } from '../../catalog-page/preview';
import type { PieceContext, PieceModule } from '../../catalog/types';
import { HOLE, seededCase, seedOf, type PieceCase } from './cases';
import { around, AXIS_NAMES, boundsOf } from './extent';
import { TOLERANCE, type Finding } from './properties';

export const STEPS = 8;
export const STARTS = 4;

interface Size {
  name: string;
  range: readonly [number, number];
  axes: number[];
  at(base: PieceCase, value: number): PieceCase;
}

const PARAM_AXES: Record<string, number[]> = {
  width: [0],
  depth: [2],
  length: [2],
  height: [1],
  diameter: [0, 2],
};

function sizesOf(type: CatalogType): Size[] {
  if (isPlacedKind(type))
    return Object.entries(type.params).flatMap(([key, spec]): Size[] => {
      const axes = PARAM_AXES[key];
      if (!axes || spec.type !== 'length' || !(spec.min < spec.max)) return [];
      return [
        {
          name: key,
          range: [spec.min, spec.max],
          axes: key === 'diameter' && !type.params.height ? [0, 1, 2] : axes,
          at: (base, value) => {
            const values = { ...base.values, [key]: value };
            return { ...base, values, ctx: previewContext(type, values) };
          },
        },
      ];
    });
  const hole = (key: 'width' | 'height' | 'wallDepth', axis: number): Size => ({
    name: `the hole's ${key}`,
    range: HOLE[key],
    axes: [axis],
    at: (base, value) => ({ ...base, ctx: { ...base.ctx, [key]: value } as PieceContext }),
  });
  if (type.placement === 'roof') return [hole('width', 0), hole('height', 2)];
  if (type.placement === 'fence') return [hole('width', 0), hole('height', 1)];
  return [hole('width', 0), hole('height', 1)];
}

export function shrinkingOf(type: CatalogType, module: PieceModule): Finding[] {
  const findings: Finding[] = [];
  const values = defaultParams(type);
  const starts: PieceCase[] = [
    { name: 'default', values, ctx: previewContext(type, values) },
    ...Array.from({ length: STARTS }, (_, i) => seededCase(type, 'random', seedOf(type.id) + i)),
  ];
  for (const size of sizesOf(type))
    for (const start of starts) {
      let before: { value: number; extent: number[] } | undefined;
      for (let step = 0; step <= STEPS; step++) {
        const value = size.range[0] + ((size.range[1] - size.range[0]) * step) / STEPS;
        const c = size.at(start, value);
        const box = around(module.parts(c.values, c.ctx).map(boundsOf));
        const extent = box.map(([low, high]) => high - low);
        const slack = (type.allowance?.nominal ?? 0) * value + TOLERANCE;
        for (const axis of size.axes)
          if (before && before.extent[axis]! - extent[axis]! > slack)
            findings.push({
              property: 'monotone',
              subject: `${size.name} along ${AXIS_NAMES[axis]}`,
              by: before.extent[axis]! - extent[axis]!,
              what: `${size.name} ${before.value.toFixed(3)} to ${value.toFixed(3)} makes the piece ${((before.extent[axis]! - extent[axis]!) * 1000).toFixed(1)} mm smaller along ${AXIS_NAMES[axis]} (${start.name})`,
            });
        before = { value, extent };
      }
    }
  return findings;
}
