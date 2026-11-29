export interface Clock {
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export const realClock: Clock = {
  setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id as ReturnType<typeof globalThis.setTimeout>),
};

type Cancel = () => void;

export interface Scope {
  readonly signal: AbortSignal;
  readonly ended: boolean;
  end(): void;
  onEnd(run: () => void): Cancel;
  after(ms: number, run: () => void): Cancel;
  every(ms: number, run: () => void): Cancel;
  frame(run: (time: number) => void): Cancel;
  idle(run: () => void, fallbackMs: number): Cancel;
  sleep(ms: number): Promise<void>;
  listen<K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    listener: (event: WindowEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): Cancel;
  listen<K extends keyof DocumentEventMap>(
    target: Document,
    type: K,
    listener: (event: DocumentEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): Cancel;
  listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): Cancel;
  listen(
    target: EventTarget,
    type: string,
    listener: (event: Event) => void,
    options?: boolean | AddEventListenerOptions,
  ): Cancel;
  child(): Scope;
}

const nothing: Cancel = () => undefined;

export function createScope(clock: Clock = realClock): Scope {
  const controller = new AbortController();
  const endings = new Set<() => void>();
  let ended = false;

  const owned = (start: (fired: () => void) => Cancel): Cancel => {
    if (ended) return nothing;
    let pending = true;
    const settled = () => {
      pending = false;
      endings.delete(cancel);
    };
    const cancel = () => {
      if (!pending) return;
      settled();
      stop();
    };
    const stop = start(settled);
    endings.add(cancel);
    return cancel;
  };

  const scope: Scope = {
    signal: controller.signal,
    get ended() {
      return ended;
    },
    end() {
      if (ended) return;
      ended = true;
      controller.abort();
      const all = [...endings];
      endings.clear();
      for (const run of all) run();
    },
    onEnd(run) {
      if (ended) {
        run();
        return nothing;
      }
      endings.add(run);
      return () => void endings.delete(run);
    },
    after: (ms, run) =>
      owned((fired) => {
        const id = clock.setTimeout(() => {
          fired();
          run();
        }, ms);
        return () => clock.clearTimeout(id);
      }),
    every: (ms, run) =>
      owned(() => {
        const id = globalThis.setInterval(run, ms);
        return () => globalThis.clearInterval(id);
      }),
    frame: (run) =>
      owned((fired) => {
        const id = globalThis.requestAnimationFrame((time) => {
          fired();
          run(time);
        });
        return () => globalThis.cancelAnimationFrame(id);
      }),
    idle: (run, fallbackMs) => {
      if (typeof globalThis.requestIdleCallback !== 'function') return scope.after(fallbackMs, run);
      return owned((fired) => {
        const id = globalThis.requestIdleCallback(() => {
          fired();
          run();
        });
        return () => globalThis.cancelIdleCallback(id);
      });
    },
    sleep: (ms) =>
      new Promise<void>((resolve) => {
        if (ended) return resolve();
        const forget = scope.onEnd(resolve);
        scope.after(ms, () => {
          forget();
          resolve();
        });
      }),
    listen: (
      target: EventTarget,
      type: string,
      listener: (event: never) => void,
      options?: boolean | AddEventListenerOptions,
    ) =>
      owned(() => {
        const heard = listener as EventListener;
        target.addEventListener(type, heard, options);
        return () => target.removeEventListener(type, heard, options);
      }),
    child() {
      const child = createScope(clock);
      child.onEnd(scope.onEnd(() => child.end()));
      return child;
    },
  };
  return scope;
}

export function inScope(run: (scope: Scope) => void | Promise<void>): () => void {
  const scope = createScope();
  const result = run(scope);
  if (result)
    result.catch((error: unknown) => {
      if (!scope.ended) throw error;
    });
  return () => scope.end();
}

export interface Runs {
  readonly current: Scope;
  start(): Scope;
  end(): void;
}

export function latestWins(make: () => Scope = createScope): Runs {
  let current = make();
  return {
    get current() {
      return current;
    },
    start() {
      current.end();
      current = make();
      return current;
    },
    end() {
      current.end();
    },
  };
}
