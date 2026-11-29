import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-global-listeners');

const KEYDOWN_ADDED_AGAIN_ON_EVERY_RENDER = `
function Viewer() {
  const onKey = (e: KeyboardEvent) => {
    const action = walking ? undefined : shortcutFor(e);
    if (!action || (!editing && action !== 'deselect')) return;
    if (action === 'undo') dispatch({ type: 'undo' });
  };
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
}
`;

const KEYDOWN_ON_A_SCOPE = `
function Viewer() {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const action = walking ? undefined : shortcutFor(e);
    if (!action || (!editing && action !== 'deselect')) return;
    if (action === 'undo') dispatch({ type: 'undo' });
  });
  useEffect(() => inScope((scope) => void scope.listen(window, 'keydown', onKey)), []);
}
`;

describe('stale-async/no-global-listeners', () => {
  it('fails the keydown listener that was added again on every render and missed a key', () => {
    const messages = lint(KEYDOWN_ADDED_AGAIN_ON_EVERY_RENDER);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^window\.addEventListener outlives what added it/);
    assert.match(messages[0], /scope\.listen\(window, type, listener\)/);
    assert.match(messages[0], /apps\/web\/src\/scope\/scope\.ts.*useEffectEvent/);
  });

  it('passes the same listener on a scope, read through useEffectEvent', () => {
    assert.deepEqual(lint(KEYDOWN_ON_A_SCOPE), []);
  });

  it('fails document, window.document and globalThis, outside a component as well', () => {
    for (const code of [
      "document.addEventListener('visibilitychange', update);",
      "window.document.addEventListener('pointerdown', dismiss);",
      "globalThis.addEventListener('popstate', listener);",
      "export function subscribe(onChange: () => void) { window.addEventListener('popstate', onChange); }",
    ])
      assert.equal(lint(code).length, 1, code);
  });

  it('passes an element of its own, removing a listener, and a name of its own', () => {
    for (const code of [
      "bar.addEventListener('sakuga:done', leave, { once: true });",
      "window.removeEventListener('keydown', onKey);",
      "emitter.addEventListener('ping', pong);",
    ])
      assert.deepEqual(lint(code), [], code);
  });
});
