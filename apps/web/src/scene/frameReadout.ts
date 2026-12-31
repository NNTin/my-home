import { useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useRef } from 'react';
import { Matrix4 } from 'three';
import type { FrameGovernor } from '../quality/governor';
import { viewerFrames } from '../quality/renderCount';
import { askedFrames, askingAs, type Asked, type Invalidate } from '../graphics/frameRequests';

export interface FrameReadout {
  at: number;
  drawn: number;
  asks: Record<string, Asked>;
  camera: { moves: number; last: number | null; at: [number, number, number] };
  loop: { owed: number; held: string; state: string; frameloop: string };
}

declare global {
  interface Window {
    __myHomeFrameReadout?: () => FrameReadout;
  }
}

interface CameraTrack {
  moves: number;
  last: number | null;
  seen: Matrix4;
}

export function useFrameAsks(governor: FrameGovernor): (name: string) => Invalidate {
  const get = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);
  const track = useRef<CameraTrack>({ moves: 0, last: null, seen: new Matrix4() });
  useFrame(({ camera }) => {
    const seen = track.current;
    if (seen.seen.equals(camera.matrixWorld)) return;
    seen.seen.copy(camera.matrixWorld);
    seen.moves += 1;
    seen.last = performance.now();
  });
  useEffect(() => {
    window.__myHomeFrameReadout = () => {
      const state = get();
      const { x, y, z } = state.camera.position;
      const { moves, last } = track.current;
      return {
        at: performance.now(),
        drawn: viewerFrames().count,
        asks: askedFrames(),
        camera: { moves, last, at: [x, y, z] },
        loop: {
          owed: state.internal.frames,
          held: governor.held,
          state: governor.state,
          frameloop: state.frameloop,
        },
      };
    };
    return () => {
      delete window.__myHomeFrameReadout;
    };
  }, [get, governor]);
  return useCallback((name: string) => askingAs(invalidate, name), [invalidate]);
}
