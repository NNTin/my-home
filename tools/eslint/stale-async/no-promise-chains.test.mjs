import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-promise-chains');

const QUIET_RESTORE_MISSED_A_TAP = `
function useCompass(initialMode: Mode) {
  useEffect(() => {
    if (initialMode !== 'sensors' || !supported || !needsPermission()) return;
    let current = true;
    const request = (DeviceOrientationEvent as unknown as PermissionRequest).requestPermission!;
    Promise.resolve()
      .then(() => request.call(DeviceOrientationEvent))
      .then(
        (result) => {
          if (current && result === 'granted') setWanted(true);
        },
        () => {},
      );
    return () => {
      current = false;
    };
  }, []);
}
`;

const QUIET_RESTORE_IN_A_SCOPE = `
function useCompass(initialMode: Mode) {
  useEffect(() => {
    if (initialMode !== 'sensors' || !supported || !needsPermission()) return;
    return inScope(async (scope) => {
      const result = await asked();
      if (scope.ended || chosen.current) return;
      if (result === 'granted') setWanted(true);
    });
  }, [initialMode]);
}
`;

describe('stale-async/no-promise-chains', () => {
  it('fails the quiet compass restore as it was when a real tap was not covered', () => {
    const messages = lint(QUIET_RESTORE_MISSED_A_TAP);
    assert.equal(messages.length, 2);
    for (const message of messages) {
      assert.match(message, /^\.then\( writes when the promise settles, wanted or not/);
      assert.match(message, /inScope\(async \(scope\).*apps\/web\/src\/scope\/scope\.ts/);
    }
  });

  it('passes the same restore as an async function in a scope', () => {
    assert.deepEqual(lint(QUIET_RESTORE_IN_A_SCOPE), []);
  });

  it('fails .catch( and .finally( too, each by its name', () => {
    const messages = lint(
      'save().catch(() => setToast("The image could not be saved")).finally(() => setSaving(false));',
    );
    assert.deepEqual(
      messages.map((message) => message.split(' ')[0]),
      ['.catch(', '.finally('],
    );
  });

  it('passes await with try, catch and finally, and a property that is only named then', () => {
    for (const code of [
      'async function save() { try { await write(); } catch { fail(); } finally { setSaving(false); } }',
      'const next = step.then;',
      "const handlers = { then: 'after', catch: 'error' };",
    ])
      assert.deepEqual(lint(code), [], code);
  });
});
