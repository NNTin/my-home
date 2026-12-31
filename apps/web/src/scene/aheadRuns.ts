import { latestWins, type Scope } from '../scope/scope';
import { programIds, type AheadOf, type AheadRuns } from './compileAhead';
import { laterSources } from './laterSources';
import { compileLater, linkEach } from './shaderWarmUp';
import type { WarmSteps } from './warm-up';

const IDLE_FALLBACK_MS = 200;

export function idleSteps(scope: Scope): WarmSteps {
  return {
    next: () =>
      new Promise<void>((resolve) => {
        if (scope.ended) return resolve();
        const forget = scope.onEnd(resolve);
        scope.idle(() => {
          forget();
          resolve();
        }, IDLE_FALLBACK_MS);
      }),
    done: () => undefined,
    ended: () => scope.ended,
  };
}

export class LaterCompiles {
  private readonly runs = latestWins();
  private running: Promise<void> = Promise.resolve();

  start(run: (scope: Scope) => Promise<void>): void {
    this.running = run(this.runs.start());
  }

  async settled(): Promise<void> {
    let awaited: Promise<void>;
    do {
      awaited = this.running;
      await awaited;
    } while (awaited !== this.running);
  }

  end(): void {
    this.runs.end();
  }
}

export function aheadRuns(of: AheadOf): AheadRuns {
  const { gl, get, output, finishSet, pending } = of;
  const later = new LaterCompiles();
  const linked = new WeakSet<object>();
  const seen = () => {
    for (const id of programIds(gl)) pending.current.programs.add(id);
  };
  const run = async (scope: Scope) => {
    const steps = idleSteps(scope);
    await steps.next();
    if (steps.ended()) return;
    try {
      const { scene, camera } = get();
      const sources = laterSources(finishSet);
      await compileLater(
        { renderer: gl, scene, camera, sources },
        () => output.target('fast'),
        steps,
        seen,
      );
      await linkEach(gl, steps, linked);
    } catch {
      return;
    } finally {
      seen();
    }
  };
  return {
    start: () => later.start(run),
    settled: () => later.settled(),
    end: () => later.end(),
  };
}
