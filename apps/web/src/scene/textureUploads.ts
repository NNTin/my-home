import { useEffect, useRef } from 'react';
import type { WebGLRenderer } from 'three';
import { textureFailed, type FinishTextures } from '../finishes/textures';
import type { FrameGovernor } from '../quality/governor';
import { createScope } from '../scope/scope';

const TEXTURE_FAILED = 'Some surfaces could not be loaded';

export function useTextureUploads(
  textures: FinishTextures,
  {
    governor,
    invalidate,
    gl,
    notice,
  }: {
    governor: FrameGovernor;
    invalidate: () => void;
    gl: WebGLRenderer;
    notice: { readonly current: ((message: string) => void) | undefined };
  },
) {
  const noticed = useRef(false);
  useEffect(() => {
    governor.setMoving('textures', textures.pending > 0);
    const off = textures.subscribe((event) => {
      if (textureFailed(event) && !noticed.current) {
        noticed.current = true;
        notice.current?.(TEXTURE_FAILED);
      }
      governor.setMoving('textures', textures.pending > 0);
    });
    const tasks = createScope();
    let queued = false;
    const next = () => {
      queued = false;
      if (textures.handOverNext()) wake();
      invalidate();
    };
    const wake = () => {
      if (queued) return;
      queued = true;
      tasks.after(0, next);
    };
    const unpaced = textures.pace({ waiting: wake, upload: (t) => gl.initTexture(t) });
    return () => {
      off();
      tasks.end();
      unpaced();
      governor.setMoving('textures', false);
    };
  }, [textures, governor, invalidate, gl, notice]);
}
