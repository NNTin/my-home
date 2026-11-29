import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-raw-timers');

const LOADING_WAITS_NEVER_CANCELLED = `
function end(s: Session, bar: HTMLElement) {
  s.ending = true;
  const leave = () => {
    if (session !== s) return;
    if (calm()) return remove(s);
    afterEffects(HOLD_MS, () => {
      if (session !== s) return;
      document.getElementById('boot')?.setAttribute('data-leaving', '');
      s.timers.push(setTimeout(() => remove(s), LEAVE_MS));
    });
  };
  if (!upgraded(bar)) return leave();
  bar.addEventListener('sakuga:done', leave, { once: true });
}
`;

const LOADING_WAITS_ON_A_SCOPE = `
function end(s: Session, bar: HTMLElement) {
  s.ending = true;
  const leave = () => {
    if (calm()) return remove(s);
    afterEffects(s.scope, HOLD_MS, () => {
      document.getElementById('boot')?.setAttribute('data-leaving', '');
      s.scope.after(LEAVE_MS, () => remove(s));
    });
  };
  if (!upgraded(bar)) return leave();
  s.scope.listen(bar, 'sakuga:done', leave, { once: true });
}
`;

describe('stale-async/no-raw-timers', () => {
  it('fails the loading screen as it was when a reset load left its waits running', () => {
    const messages = lint(LOADING_WAITS_NEVER_CANCELLED, 'loading.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^setTimeout is a timer nobody owns/);
    assert.match(messages[0], /scope\.after\(ms, run\).*apps\/web\/src\/scope\/scope\.ts/);
  });

  it('passes the same waits on the session scope', () => {
    assert.deepEqual(lint(LOADING_WAITS_ON_A_SCOPE, 'loading.ts'), []);
  });

  it('fails each timer, bare or on window, called or passed on, and names its replacement', () => {
    for (const [code, use] of [
      ['setTimeout(run, 10);', 'scope.after(ms, run)'],
      ['window.setTimeout(run, 10);', 'scope.after(ms, run)'],
      ['const timer = window.setInterval(tick, 250);', 'scope.every(ms, run)'],
      ['globalThis.setInterval(tick, 250);', 'scope.every(ms, run)'],
      ['const id = requestAnimationFrame(apply);', 'scope.frame(run)'],
      [
        'const idle = window.requestIdleCallback ?? ((run: () => void) => later(run));',
        'scope.idle(run, fallbackMs)',
      ],
      ['const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));', 'scope.sleep(ms)'],
      ['const wait = setTimeout;', 'scope.after(ms, run)'],
    ]) {
      const messages = lint(code);
      assert.equal(messages.length, 1, code);
      assert.ok(messages[0].includes(use), `${code}: ${messages[0]}`);
    }
  });

  it('passes a clock that is handed in, a name of its own, a type, and fake timers', () => {
    for (const code of [
      'this.timer = this.clock.setTimeout(() => this.settle(), 100);',
      'const clock = { setTimeout(run: () => void, ms: number) { return 1; } };',
      'function wait(setTimeout: (run: () => void) => void) { setTimeout(() => {}); }',
      'let timer: ReturnType<typeof setTimeout> | undefined;',
      "vi.useFakeTimers(); vi.advanceTimersByTime(10); vi.stubGlobal('requestAnimationFrame', step);",
      'scope.after(10, run); scope.every(10, run); scope.frame(run);',
    ])
      assert.deepEqual(lint(code), [], code);
  });
});
