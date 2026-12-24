// Every 2D canvas of the HUD is drawn on the CPU (AGENTS.md § Changes made here, C7). A GPU 2D canvas is
// rate-limited by Chrome: its frame waits for the GPU to finish an earlier one, so one drawing can hold the main
// thread for as long as the page's 3D view keeps the GPU busy (#698 the effects layers, #777 the toggle's own canvas).
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
/** The core and every element: a folder with a script of its own name. */
const FILES = [
  'core.js',
  ...readdirSync(root)
    .map((name) => `${name}/${name}.js`)
    .filter((file) => existsSync(path.join(root, file))),
];

/** Every 2D context a source asks for that is not on the CPU, as `line: call`. */
export function gpuContexts(source) {
  const found = [];
  source.split('\n').forEach((line, index) => {
    for (const [call, , options] of line.matchAll(
      /getContext\(\s*(['"`])2d\1\s*(?:,\s*([^)]*?)\s*)?\)/g,
    )) {
      if (options !== 'CPU' && options !== 'fx.CPU') found.push(`${index + 1}: ${call}`);
    }
  });
  return found;
}

test('a 2D context without the CPU option is found, one with it is not', () => {
  assert.deepEqual(gpuContexts("a\nthis.c = this.cv.getContext('2d');"), ["2: getContext('2d')"]);
  assert.deepEqual(gpuContexts('c.getContext("2d", { alpha: false })'), [
    '1: getContext("2d", { alpha: false })',
  ]);
  assert.deepEqual(
    gpuContexts("c.getContext('2d', CPU); d.getContext('2d', fx.CPU); e.getContext('webgl2')"),
    [],
  );
});

test('the core gives the CPU option to the components, and it keeps a canvas off the GPU', () => {
  const core = readFileSync(path.join(root, 'core.js'), 'utf8');
  assert.match(core, /const CPU = \{ willReadFrequently: true \};/);
  assert.match(core, /window\.SakugaFX = \{[\s\S]*?\bCPU,[\s\S]*?\n\};/);
});

test('the elements are found', () => {
  assert.ok(FILES.includes('toggle/toggle.js') && FILES.length > 20, FILES.join(' '));
});

for (const file of FILES) {
  test(`${file}: every 2D canvas is drawn on the CPU`, () => {
    assert.deepEqual(gpuContexts(readFileSync(path.join(root, file), 'utf8')), []);
  });
}
