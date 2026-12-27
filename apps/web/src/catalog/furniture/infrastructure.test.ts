import { catalog, defaultParams, type CatalogType } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { pieces } from '../registry';
import type { Part } from '../types';

const within = (part: Part, [x, y, z]: [number, number, number]) =>
  [x, y, z].every(
    (v, axis) => Math.abs(v - (part.center[axis] ?? 0)) <= (part.size[axis] ?? 0) / 2 + 1e-6,
  );

const withStatus = catalog.types.filter(
  (t): t is CatalogType & Required<Pick<CatalogType, 'status'>> => Boolean(t.status),
);

describe('status elements on their pieces', () => {
  it.each(withStatus.map((t) => [t.id, t] as const))(
    '%s draws every element it names',
    (_id, type) => {
      const values = defaultParams(type);
      const parts = pieces.get(type.id)?.parts(values, { width: 0, height: 0, wallDepth: 0 }) ?? [];
      const lit = type.id === 'furniture.screen' ? parts : parts.filter((p) => p.material?.glow);
      for (const element of type.status(values))
        expect(
          lit.some((part) => within(part, element.at)),
          `${type.id}/${element.id} at ${element.at.join(', ')}`,
        ).toBe(true);
    },
  );
});
