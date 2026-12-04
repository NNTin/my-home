# Stale work: scopes and "latest wins"

Work that was started (a fetch, a timer, a listener, a lazy import) can finish after it has stopped being wanted.
`apps/web/src/scope/scope.ts` is the one owner of "is this still wanted" in the web app. Nothing else keeps a
flag, a counter, a timer or an `AbortController` for it.

## A scope

A scope is one piece of wanted work. It ends once (`scope.end()`; ending twice is harmless), and with it:

| What                                   | When the scope ends                                       |
| -------------------------------------- | --------------------------------------------------------- |
| `scope.signal`                         | is aborted: pass it to every api GET                      |
| `scope.after(ms, run)`                 | never fires                                               |
| `scope.every(ms, run)`                 | stops                                                     |
| `scope.frame(run)`                     | the animation frame is cancelled                          |
| `scope.idle(run, fallbackMs)`          | the idle callback (or its timer) is cancelled             |
| `scope.listen(target, type, listener)` | the listener is removed                                   |
| `await scope.sleep(ms)`                | resumes at once: ask `scope.ended` next                   |
| `scope.onEnd(run)`                     | `run` is called, once                                     |
| `scope.child()`                        | the child ends too (a child that ends alone is forgotten) |

After an `await`, and in a callback that the scope cannot cancel (a promise, the Sakuga clock), the code asks
`scope.ended` and returns. An ended scope starts nothing: its `after`, `every`, `frame`, `idle` and `listen` do
nothing, and `onEnd` runs at once.

`createScope(clock)` takes the timers of `after` and `sleep` from a clock that is handed in (the governor's tests).

## Where a scope comes from

- **An effect:** `useEffect(() => inScope((scope) => { … }), deps)`. `inScope` makes the scope, runs the function
  and returns the cleanup that ends it. The function may be `async`; a failure after the end is dropped.
  `react-hooks/exhaustive-deps` reads the deps through it.
- **A handler in a component:** `const runs = useRuns()` (`scope/useRuns.ts`), then `const run = runs.start()` in
  the handler. The run before ends; the last one ends on unmount.
- **A class or a module:** `latestWins()`. `runs.start()` ends the run before and returns the new one;
  `runs.current` is the one that counts now; `runs.end()` ends it and starts none. Code after an `await` asks the
  run it started with (`run.ended`), never a counter. `latestWins(() => owner.child())` makes its runs inside a
  scope.

## The latest value in an effect

An effect that reads a value without reacting to it reads it through React's `useEffectEvent`, and lists every
other value in its deps. A listener on `window` or `document` is such a handler:

```tsx
const onKey = useEffectEvent((event: KeyboardEvent) => act(event, walking));
useEffect(() => inScope((scope) => void scope.listen(window, 'keydown', onKey)), []);
```

## The lint rules

The plugin `stale-async` (`tools/eslint/stale-async/`, one file and one test per rule) holds `apps/web/src`,
tests included, with `scope/scope.ts` as the only file outside it. Every rule is an error, and so is
`react-hooks/exhaustive-deps`. Each message names what to use instead.

| Rule                                                             | What it fails                                                                           |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `stale-async/no-raw-timers`                                      | `setTimeout`, `setInterval`, `requestIdleCallback`, `requestAnimationFrame`             |
| `stale-async/no-promise-chains`                                  | `.then(`, `.catch(`, `.finally(`                                                        |
| `stale-async/no-abort-controller`                                | `new AbortController()`                                                                 |
| `stale-async/no-global-listeners`                                | `addEventListener` on `window` or `document`                                            |
| `stale-async/no-liveness-guard`                                  | a flag set in a cleanup, or a counter that is stepped, and asked later                  |
| `stale-async/no-dropped-wait`                                    | `afterEffects(ms, run)` whose cancel nobody keeps: `scope.onEnd(afterEffects(ms, run))` |
| `stale-async/no-disable`                                         | an `eslint-disable` of a `react-hooks` or `stale-async` rule                            |
| `@typescript-eslint/no-floating-promises`, `no-misused-promises` | a promise nobody waits for; an `async` function where none is expected                  |

The two type-aware rules have a configuration of their own, `eslint.types.config.js`, with the other type-aware
rules of `docs/escapes.md`, which `pnpm lint` runs after the main one (CI's `check` job). The commit hook and the editors read `eslint.config.js` only: type
information doubles a lint run, and it cannot read a file that is not on disk.

A test never waits for real time: `vi.useFakeTimers()` and `vi.advanceTimersByTimeAsync(ms)`.
