import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ownModules, piecesIn, unnamed, unnamedViews, viewsIn } from './check-named.mjs';

const line = (piece, n) =>
  `{"id":"${piece}/${n}","group":{"kind":"placement","id":"${piece}"},"piece":"${piece}","shape":{"kind":"box"}}`;
const diff = (...changes) =>
  [
    'diff --git a/apps/web/src/catalog/__golden__/furniture.json b/apps/web/src/catalog/__golden__/furniture.json',
    '--- a/apps/web/src/catalog/__golden__/furniture.json',
    '+++ b/apps/web/src/catalog/__golden__/furniture.json',
    '@@ -10,2 +10,2 @@',
    ...changes,
  ].join('\n');

describe('the pieces of a golden diff', () => {
  it('are read from changed draw items and triangle counts, not from the file headers', () => {
    const pieces = piecesIn(
      diff(
        `-  ${line('appliance.fridge-freezer', 4)},`,
        `+  ${line('appliance.fridge-freezer', 4)},`,
        '-  "kitchen.base-cabinet": 312,',
        '+  "kitchen.base-cabinet": 336,',
        `   ${line('furniture.bed', 0)},`,
      ),
    );
    assert.deepEqual([...pieces].sort(), ['appliance.fridge-freezer', 'kitchen.base-cabinet']);
  });

  it("a type's own module is its folder under catalog/", () => {
    assert.deepEqual(
      [
        ...ownModules([
          'apps/web/src/catalog/kitchen/base-cabinet/index.ts',
          'apps/web/src/catalog/cabinet.ts',
          'docs/catalog.md',
        ]),
      ],
      ['kitchen.base-cabinet'],
    );
  });
});

describe('a type changed by another module', () => {
  const kitchenHandles = {
    files: [
      'apps/web/src/catalog/cabinet.ts',
      'apps/web/src/catalog/kitchen/base-cabinet/index.ts',
      'apps/web/src/catalog/__golden__/furniture.json',
    ],
    goldenDiff: diff(
      `-  ${line('kitchen.base-cabinet', 2)},`,
      `+  ${line('kitchen.base-cabinet', 2)},`,
      `-  ${line('appliance.fridge-freezer', 4)},`,
      `+  ${line('appliance.fridge-freezer', 4)},`,
    ),
  };

  it("fails when not named: the kitchen's handles changing the fridge", () => {
    assert.deepEqual(unnamed({ ...kitchenHandles, body: 'New handles for the kitchen.' }), [
      'appliance.fridge-freezer',
    ]);
  });

  it('passes when the description names it', () => {
    assert.deepEqual(
      unnamed({
        ...kitchenHandles,
        body: 'The handles change `appliance.fridge-freezer` too, on purpose.',
      }),
      [],
    );
  });

  it('a longer id does not name a shorter one', () => {
    const one = { files: [], goldenDiff: diff(`+  ${line('furniture.table', 0)},`) };
    assert.deepEqual(unnamed({ ...one, body: 'furniture.table-lamp' }), ['furniture.table']);
    assert.deepEqual(unnamed({ ...one, body: 'furniture.table.' }), []);
  });

  it("passes a type's own change, and a pull request without golden changes", () => {
    assert.deepEqual(
      unnamed({
        files: ['apps/web/src/catalog/kitchen/base-cabinet/parts.ts'],
        goldenDiff: diff(`+  ${line('kitchen.base-cabinet', 0)},`),
        body: '',
      }),
      [],
    );
    assert.deepEqual(
      unnamed({ files: ['apps/web/src/catalog/cabinet.ts'], goldenDiff: '', body: '' }),
      [],
    );
  });
});

describe('a view changed in the visual baseline', () => {
  const sha = (c) => c.repeat(64);
  const baselineDiff = [
    'diff --git a/.claude/skills/my-home-environments/scripts/visual-baseline.json b/.claude/skills/my-home-environments/scripts/visual-baseline.json',
    '--- a/.claude/skills/my-home-environments/scripts/visual-baseline.json',
    '+++ b/.claude/skills/my-home-environments/scripts/visual-baseline.json',
    '@@ -9,1 +9,1 @@',
    `-    "phone": "${sha('a')}",`,
    `+    "phone": "${sha('b')}",`,
    `-    "orbit-180": "${sha('c')}",`,
    `+    "orbit-180": "${sha('d')}",`,
    '-  "browser": "chromium 159.0.8154.6",',
  ].join('\n');

  it('is read from the hash lines, not from the browser line or the file headers', () => {
    assert.deepEqual([...viewsIn(baselineDiff)].sort(), ['orbit-180', 'phone']);
  });

  it('fails until the description names it in backticks', () => {
    assert.deepEqual(unnamedViews({ baselineDiff, body: 'The phone is lit again.' }), [
      'orbit-180',
      'phone',
    ]);
    assert.deepEqual(
      unnamedViews({
        baselineDiff,
        body: '`phone`: lit again. `orbit-180`: the coast now ends where the drag does.',
      }),
      [],
    );
    assert.deepEqual(unnamedViews({ baselineDiff: '', body: '' }), []);
  });
});

describe('the script', () => {
  it('refuses to run without the diff and the description', async () => {
    const { main } = await import('./check-named.mjs');
    const errors = [];
    assert.equal(main(['--diff', 'a', 'b'], { error: (e) => errors.push(e) }), 2);
    assert.match(errors[0], /--body <the pull request description, as a file>/);
  });
});
