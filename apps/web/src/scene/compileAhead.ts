import { useEffect, useMemo, type RefObject } from 'react';
import type { Camera, Scene, WebGLRenderer } from 'three';
import type { FinishMaterials } from '../finishes/materials';
import type { Environments } from './frameGraphics';
import { DRAWN_WAIT_MS, gpuIdle, type FrameOutput } from './output';
import { laterSources } from './laterSources';
import { probeProgram } from './perfGroups';
import { compileLater, idleSteps, LaterCompiles, linkEach } from './shaderWarmUp';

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
    const sources = laterSources(finishSet, environments);
    const linked = new WeakSet<object>();
    const seen = () => {
      for (const id of programIds(gl)) pending.current.programs.add(id);
    };
    const run = async (scope: Parameters<Parameters<LaterCompiles['start']>[0]>[0]) => {
      const { scene, camera } = get();
      const steps = idleSteps(scope);
      try {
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
