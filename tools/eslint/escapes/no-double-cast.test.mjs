import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-double-cast');

const CONTROLS_CAST_IN_EACH_FILE = `
export function Inspector() {
  const controls = useThree((s) => s.controls) as unknown as Controls | null;
  return controls;
}
`;

const CONTROLS_THROUGH_ONE_HOOK = `
export function Inspector() {
  const controls = useControls();
  return controls;
}
`;

describe('escapes/no-double-cast', () => {
  it('fails the controls cast that the inspector copied from the compass', () => {
    const messages = lint(CONTROLS_CAST_IN_EACH_FILE);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^`as unknown as` claims a type the compiler cannot check/);
    assert.match(messages[0], /type guard/);
    assert.match(messages[0], /zod schema of @my-home\/shared/);
    assert.match(messages[0], /typed wrapper module/);
    assert.match(messages[0], /docs\/escapes\.md/);
  });

  it('passes the controls read through one typed hook', () => {
    assert.deepEqual(lint(CONTROLS_THROUGH_ONE_HOOK), []);
  });

  it('fails each form of the double cast, through any too', () => {
    assert.match(lint('const a = b as any as C;', 'a.ts')[0], /^`as any as`/);
    assert.equal(lint('const a = <C>(<unknown>b);', 'a.ts').length, 1);
    assert.equal(lint('const a = (b as unknown) as C;', 'a.ts').length, 1);
  });

  it('leaves a single cast and a cast to unknown alone', () => {
    for (const code of ['const a = b as C;', 'const a = b as unknown;', 'const a = [1] as const;'])
      assert.deepEqual(lint(code, 'a.ts'), [], code);
  });
});
