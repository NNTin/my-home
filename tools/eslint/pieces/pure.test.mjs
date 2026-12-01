import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PURE_GLOBALS } from './pure.mjs';
import { linting } from './testing.mjs';

const lint = linting('pure');
const catalog = fileURLToPath(new URL('../../../apps/web/src/catalog', import.meta.url));
const MODULE = `${catalog}/garden/shrub/index.ts`;

const A_SHRUB_THAT_DIFFERS_ON_EVERY_VISIT = `
import { Mesh } from 'three';
import { useWalk } from '../../../walk/useWalk';
import { box, colorParam } from '../../parts';
import { definePiece } from '../../types';
import { sizeOf } from '../../furniture/size';

export default definePiece({
  id: 'garden.shrub',
  parts: (values) => {
    const { width: w, height: h } = sizeOf(values);
    const season = new Date().getMonth();
    const wide = window.innerWidth > 800 ? 14 : 7;
    return Array.from({ length: wide }, () =>
      box([Math.random() * w, h / 2, 0], [0.07, 0.07, 0.07], colorParam(values, 'leafColor'), 'body'),
    );
  },
  dimensions: () => [],
});
`;

const A_SHRUB_FROM_ITS_VALUES = `
import type { ParamValues } from '@my-home/shared';
import type { Vec2 } from '../../../geom/types';
import { box, colorParam } from '../../parts';
import { definePiece } from '../../types';
import { sizeOf } from '../../furniture/size';
import { jitter } from '../random';

const around = (values: ParamValues): Vec2[] =>
  Array.from({ length: 7 }, (_, i) => [jitter(i) * sizeOf(values).width, Math.max(0, i)]);

export default definePiece({
  id: 'garden.shrub',
  parts: (values) =>
    around(values).map(([x]) => box([x, 0.2, 0], [0.07, 0.07, 0.07], colorParam(values, 'leafColor'), 'body')),
  dimensions: () => [],
});
`;

describe('pieces/pure', () => {
  it('fails a piece that reads the time, the page and chance, and imports the scene', () => {
    const messages = lint(A_SHRUB_THAT_DIFFERS_ON_EVERY_VISIT, MODULE);
    assert.equal(messages.length, 5);
    assert.match(messages.join('\n'), /imports "three".*catalog\/parts\.ts.*@my-home\/shared/s);
    assert.match(messages.join('\n'), /imports "\.\.\/\.\.\/\.\.\/walk\/useWalk"/);
    assert.match(messages.join('\n'), /Math\.random\(\).*jitter\(seed\).*garden\/random\.ts/s);
    assert.match(messages.join('\n'), /Date in a piece module.*a value of the type/s);
    assert.match(messages.join('\n'), /window in a piece module/);
  });

  it('fails each global of the page, of storage, of the network and of time, by its name', () => {
    assert.deepEqual(PURE_GLOBALS, [
      'Date',
      'window',
      'document',
      'navigator',
      'globalThis',
      'performance',
      'localStorage',
      'sessionStorage',
      'indexedDB',
      'caches',
      'fetch',
      'XMLHttpRequest',
      'crypto',
      'setTimeout',
      'setInterval',
      'clearTimeout',
      'clearInterval',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
    ]);
    for (const name of PURE_GLOBALS) {
      const messages = lint(`export const read = () => ${name};`, MODULE);
      assert.equal(messages.length, 1, name);
      assert.match(messages[0], new RegExp(`^${name} in a piece module: .* Use `), name);
    }
  });

  it('passes a piece that is drawn from its values with the catalogue, geom and the shared package', () => {
    assert.deepEqual(lint(A_SHRUB_FROM_ITS_VALUES, MODULE), []);
  });

  it('passes a name of its own that only looks like a global, and Math used for anything else', () => {
    assert.deepEqual(
      lint('const performance = 2; export const a = Math.max(performance, Math.PI);', MODULE),
      [],
    );
  });

  it('passes every piece module of the catalogue as it is', () => {
    let count = 0;
    for (const family of readdirSync(catalog, { withFileTypes: true })) {
      if (!family.isDirectory()) continue;
      for (const variant of readdirSync(`${catalog}/${family.name}`, { withFileTypes: true })) {
        if (!variant.isDirectory()) continue;
        const file = `${catalog}/${family.name}/${variant.name}/index.ts`;
        assert.deepEqual(lint(readFileSync(file, 'utf8'), file), [], file);
        count++;
      }
    }
    assert.ok(count >= 50, `${count} modules`);
  });
});
