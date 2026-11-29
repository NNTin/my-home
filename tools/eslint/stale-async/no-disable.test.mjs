import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-disable');

const RESTORE_ONLY_FOR_THE_FIRST_MODE = `
function useCompass(initialMode: Mode) {
  useEffect(() => {
    if (initialMode !== 'sensors' || !supported || !needsPermission()) return;
    restore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
`;

const FIRST_MODE_THROUGH_AN_EFFECT_EVENT = `
function useCompass(initialMode: Mode) {
  const restoreFirstMode = useEffectEvent(() => {
    if (initialMode !== 'sensors' || !supported || !needsPermission()) return;
    restore();
  });
  useEffect(() => restoreFirstMode(), []);
}
`;

describe('stale-async/no-disable', () => {
  it('fails the compass effect that read the first mode behind a disabled exhaustive-deps', () => {
    const messages = lint(RESTORE_ONLY_FOR_THE_FIRST_MODE);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^A react-hooks rule cannot be disabled/);
    assert.match(messages[0], /useEffectEvent \(react\)/);
  });

  it('passes the same effect reading it through useEffectEvent', () => {
    assert.deepEqual(lint(FIRST_MODE_THROUGH_AN_EFFECT_EVENT), []);
  });

  it('fails every form of the directive, with a reason or among other rules, and its own rules', () => {
    for (const code of [
      '// eslint-disable-next-line react-hooks/exhaustive-deps -- only when the key changes\nf();',
      'f(); // eslint-disable-line react-hooks/rules-of-hooks',
      '/* eslint-disable react-hooks/exhaustive-deps */\nf();',
      '// eslint-disable-next-line no-console, react-hooks/set-state-in-effect\nf();',
      '// eslint-disable-next-line stale-async/no-raw-timers -- a short one\nsetTimeout(f, 1);',
    ])
      assert.equal(lint(code).length, 1, code);
  });

  it('leaves another rule, and a reason that only mentions the hooks, alone', () => {
    for (const code of [
      '// eslint-disable-next-line no-console -- the program prints\nconsole.log(1);',
      '// eslint-disable-next-line no-console -- not react-hooks/exhaustive-deps\nconsole.log(1);',
    ])
      assert.deepEqual(lint(code), [], code);
  });
});
