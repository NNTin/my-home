import { useCallback, useMemo, useRef, useState, type RefObject } from 'react';
import { generatedImagesApi, photosApi } from '../api';
import type { PoseDraw } from '../capture/poseRender';
import type { FinishTextures } from '../finishes/textures';
import type { RenderModel } from '../photos/modelRender';
import { createScope } from '../scope/scope';

export type ShotDraw = PoseDraw & {
  frame: { finishes: { textures: Pick<FinishTextures, 'unsettled' | 'subscribe'> } };
};

export interface ShotAccess {
  drawRef: RefObject<ShotDraw | undefined>;
  shot: number | undefined;
  onShot(shot: number): void;
}

const SHOWN_WAIT_MS = 2000;
const TEXTURE_WAIT_MS = 4000;
export const NOT_DRAWN = 'the 3D view is not drawn';

async function texturesLoaded({ frame }: ShotDraw) {
  const { textures } = frame.finishes;
  if (textures.unsettled === 0) return;
  const wait = createScope();
  await new Promise<void>((resolve) => {
    wait.onEnd(resolve);
    wait.after(TEXTURE_WAIT_MS, () => wait.end());
    wait.onEnd(textures.subscribe(() => textures.unsettled === 0 && wait.end()));
  });
}

async function over(earlier: Promise<unknown>) {
  try {
    await earlier;
  } catch {
    return;
  }
}

export function useModelShot(onKept?: () => unknown) {
  const drawRef = useRef<ShotDraw | undefined>(undefined);
  const [shot, setShot] = useState<number>();
  const shown = useRef<{ shot: number; done(): void } | undefined>(undefined);
  const count = useRef(0);
  const last = useRef<Promise<unknown>>(Promise.resolve());

  const onShot = useCallback((id: number) => {
    if (shown.current?.shot === id) shown.current.done();
  }, []);

  const renderModel = useCallback<RenderModel>((asked) => {
    const one = async (earlier: Promise<unknown>) => {
      await over(earlier);
      const { renderPose } = await import('../capture/capture');
      const id = ++count.current;
      const wait = createScope();
      const whole = new Promise<void>((resolve) => {
        shown.current = { shot: id, done: resolve };
      });
      setShot(id);
      try {
        await Promise.race([whole, wait.sleep(SHOWN_WAIT_MS)]);
        const draw = drawRef.current;
        if (!draw) throw new Error(NOT_DRAWN);
        await texturesLoaded(draw);
        return await renderPose(draw, asked);
      } finally {
        wait.end();
        shown.current = undefined;
        setShot((current) => (current === id ? undefined : current));
      }
    };
    const run = one(last.current);
    last.current = run;
    return run;
  }, []);

  const draw = useMemo((): ShotAccess => ({ drawRef, shot, onShot }), [shot, onShot]);
  const hud = useMemo(
    () => ({
      api: photosApi,
      pictures: { render: renderModel, api: generatedImagesApi, onKept },
    }),
    [renderModel, onKept],
  );
  return { shooting: shot !== undefined, draw, renderModel, hud };
}
