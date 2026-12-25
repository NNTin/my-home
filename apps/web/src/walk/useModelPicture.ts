import type { GeneratedImage, Photo } from '@my-home/shared';
import { useCallback, useRef, useState } from 'react';
import type { GeneratedImagesApi } from '../api';
import type { RenderModel } from '../photos/modelRender';
import { useRuns } from '../scope/useRuns';
import { failed, type Problem } from '../problem/problem';

const NOT_KEPT = "The model's picture of the photo was not kept. The photo is saved.";

export type ModelPicture = { photo: Photo } & (
  | { step: 'rendering' }
  | { step: 'kept'; id: GeneratedImage['id'] }
  | { step: 'failed'; problem: Problem }
);

export interface ModelPictures {
  picture: ModelPicture | undefined;
  keep(photo: Photo): void;
  dismiss(): void;
}

export interface PictureSource {
  render: RenderModel;
  api: Pick<GeneratedImagesApi, 'upload'>;
  onKept?: (() => unknown) | undefined;
}

export function useModelPicture(homeId: string, source: PictureSource | undefined): ModelPictures {
  const [picture, setPicture] = useState<ModelPicture>();
  const kept = useRef<{ photoId: string; id: GeneratedImage['id'] } | undefined>(undefined);
  const last = useRef<Promise<void>>(Promise.resolve());
  const runs = useRuns();

  const keep = useCallback(
    (photo: Photo) => {
      if (!source) return;
      const turn = runs.start();
      setPicture({ photo, step: 'rendering' });
      const one = async (earlier: Promise<void>) => {
        await earlier;
        try {
          const { keepModelRender } = await import('../capture/capture');
          const image = await keepModelRender({
            homeId,
            photo,
            render: source.render,
            api: source.api,
            supersedesId: kept.current?.photoId === photo.id ? kept.current.id : undefined,
          });
          kept.current = { photoId: photo.id, id: image.id };
          if (!turn.ended) setPicture({ photo, step: 'kept', id: image.id });
          void source.onKept?.();
        } catch (error) {
          if (!turn.ended) setPicture({ photo, step: 'failed', problem: failed(NOT_KEPT, error) });
        }
      };
      last.current = one(last.current);
    },
    [homeId, source, runs],
  );
  const dismiss = useCallback(() => setPicture(undefined), []);
  return { picture, keep, dismiss };
}
