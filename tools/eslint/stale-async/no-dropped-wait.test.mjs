import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-dropped-wait');

const EFFECTS_SWITCHED_BACK_ON_WITHIN_THE_FLIP = `
export function useEffectsSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(stored);
  const set = (next: boolean) => {
    setOn(next);
    const fx = sakuga();
    if (!fx) return;
    if (next) fx.calm = false;
    else afterEffects(FLIP_MS, () => (fx.calm = true));
  };
  return [on, set];
}
`;

const THE_CHOICE_OWNS_THE_WAIT = `
const choices = latestWins();

export function useEffectsSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(stored);
  const set = (next: boolean) => {
    setOn(next);
    const fx = sakuga();
    const choice = choices.start();
    if (!fx) return;
    if (next) fx.calm = false;
    else
      choice.onEnd(
        afterEffects(FLIP_MS, () => {
          fx.calm = true;
        }),
      );
  };
  return [on, set];
}
`;

describe('stale-async/no-dropped-wait', () => {
  it('fails the Effects setting as it was when a delayed callback fired after the choice changed', () => {
    const messages = lint(EFFECTS_SWITCHED_BACK_ON_WITHIN_THE_FLIP, 'effects.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^afterEffects returns its cancel, and this call drops it/);
    assert.match(
      messages[0],
      /scope\.onEnd\(afterEffects\(ms, run\)\).*apps\/web\/src\/scope\/scope\.ts/,
    );
  });

  it('passes the setting whose choice owns the wait', () => {
    assert.deepEqual(lint(THE_CHOICE_OWNS_THE_WAIT, 'effects.ts'), []);
  });

  it('fails a cancel dropped by void, and passes one that is returned, kept or given to a scope', () => {
    assert.equal(lint('void afterEffects(HOLD_MS, leave);').length, 1);
    assert.deepEqual(lint('const wait = () => afterEffects(HOLD_MS, go);'), []);
    assert.deepEqual(lint('const cancel = afterEffects(HOLD_MS, run); cancel();'), []);
    assert.deepEqual(lint('s.scope.onEnd(afterEffects(HOLD_MS, run));'), []);
  });
});
