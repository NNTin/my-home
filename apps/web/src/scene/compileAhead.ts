import { useEffect, useMemo, type RefObject } from 'react';
import type { Camera, Scene, WebGLRenderer } from 'three';
import type { FinishMaterials } from '../finishes/materials';
import { DRAWN_WAIT_MS, gpuIdle, type FrameOutput } from './output';
import { probeProgram } from './perfGroups';

export const linkedPrograms = (gl: WebGLRenderer) =>
  (gl.info.programs ?? []).filter((p) => !probeProgram(p));

export const programIds = (gl: WebGLRenderer) => linkedPrograms(gl).map((p) => p.id);

export interface CompileAhead {
  start(): void;
  whenDrawn(done: () => void): void;
}

export interface AheadRuns {
  start(): void;
  settled(): Promise<void>;
  end(): void;
}

export type LaterChunk = () => Promise<Pick<typeof import('./compile-later'), 'aheadRuns'>>;

export type BeautifulChunk = () => Promise<
  Pick<typeof import('../beautiful/render-beautiful'), 'createAmbientOcclusion'>
>;

export interface FrameChunks {
  beautiful: BeautifulChunk;
  later: LaterChunk;
}

export interface AheadOf {
  gl: WebGLRenderer;
  get: () => { scene: Scene; camera: Camera };
  output: FrameOutput;
  finishSet: FinishMaterials;
  pending: RefObject<{ programs: Set<number> }>;
}

type AheadOfWith = AheadOf & { chunk: LaterChunk | undefined };

export function useCompileAhead(of: AheadOfWith): CompileAhead {
  const { gl, get, output, finishSet, pending, chunk } = of;
  const ahead = useMemo(() => {
    let runs: Promise<AheadRuns | undefined> | undefined;
    const load = async () => {
      if (!chunk) return undefined;
      try {
        const { aheadRuns } = await chunk();
        return aheadRuns({ gl, get, output, finishSet, pending });
      } catch {
        return undefined;
      }
    };
    const loaded = async (act: (runs: AheadRuns) => unknown) => {
      const found = await runs;
      if (found) await act(found);
    };
    return {
      start() {
        runs ??= load();
        void loaded((r) => r.start());
      },
      async whenDrawn(done: () => void) {
        await gpuIdle(gl.getContext(), DRAWN_WAIT_MS);
        await loaded((r) => r.settled());
        done();
      },
      end: () => void loaded((r) => r.end()),
    };
  }, [gl, get, output, finishSet, pending, chunk]);
  useEffect(() => () => ahead.end(), [ahead]);
  return ahead;
}
