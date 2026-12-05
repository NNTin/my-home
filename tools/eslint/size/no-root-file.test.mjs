import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-root-file');

describe('size/no-root-file', () => {
  it('fails a new file at the root of the web app, naming the feature folders', () => {
    const messages = lint('export const a = 1;', 'apps/web/src/measureState.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^`apps\/web\/src` holds only `main.tsx`, `App.tsx`, `Viewer.tsx`/);
    assert.match(messages[0], /put `measureState.ts` in its feature folder/);
  });

  it('passes the entry files and the same file in its feature folder', () => {
    for (const file of ['main.tsx', 'App.tsx', 'Viewer.tsx', 'test-setup.ts'])
      assert.deepEqual(lint('export const a = 1;', `apps/web/src/${file}`), [], file);
    assert.deepEqual(lint('export const a = 1;', 'apps/web/src/measure/state.ts'), []);
    assert.deepEqual(lint('export const a = 1;', 'apps/api/src/index.ts'), []);
  });
});
