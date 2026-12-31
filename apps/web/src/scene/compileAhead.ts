import { useEffect, useMemo, type RefObject } from 'react';
import type { Camera, Scene, WebGLRenderer } from 'three';
import type { FinishMaterials } from '../finishes/materials';
import type { Environments } from './frameGraphics';
import { DRAWN_WAIT_MS, gpuIdle, type FrameOutput } from './output';
import { probeProgram } from './perfGroups';
import { latestWins, type Scope } from '../scope/scope';
import type { WarmSteps } from './warm-up';

export const linkedPrograms = (gl: WebGLRenderer) =>
  (gl.info.programs ?? []).filter((p) => !probeProgram(p));

export const programIds = (gl: WebGLRenderer) => linkedPrograms(gl).map((p) => p.id);

export interface CompileAhead {
  start(): void;
  whenDrawn(done: () => void): void;
}

export interface AheadOf {
  gl: WebGLRenderer;
  get: () => { scene: Scene; camera: Camera };
  output: FrameOutput;
  finishSet: FinishMaterials;
  environments: Environments;
  pending: RefObject<{ programs: Set<number> }>;
}

export function useCompileAhead(of: AheadOf): CompileAhead {
  const { gl, get, output, finishSet, environments, pending } = of;
  const later = useMemo(() => new LaterCompiles(), []);
  useEffect(() => () => later.end(), [later]);
  return useMemo(() => {
    const linked = new WeakSet<object>();
    const seen = () => {
      for (const id of programIds(gl)) pending.current.programs.add(id);
    };
    const run = async (scope: Scope) => {
      const steps = idleSteps(scope);
      await steps.next();
      if (steps.ended()) return;
      try {
        const { compileLater, laterSources, linkEach } = await import('./compile-later');
        const { scene, camera } = get();
        const sources = laterSources(finishSet, environments);
        const later = { renderer: gl, scene, camera, sources };
        await compileLater(later, () => output.target('fast'), steps, seen);
        await linkEach(gl, steps, linked);
      } catch {
        return;
      } finally {
        seen();
      }
    };
    return {
      start: () => later.start(run),
      whenDrawn(done) {
        const idle = async () => {
          await gpuIdle(gl.getContext(), DRAWN_WAIT_MS);
          await later.settled();
          done();
        };
        void idle();
      },
    };
  }, [gl, get, output, finishSet, environments, pending, later]);
}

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
