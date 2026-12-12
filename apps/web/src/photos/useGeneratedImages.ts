import type { GeneratedImage, GeneratedImageStatus, ImageGenerationLimit } from '@my-home/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  generatedImagesApi,
  imageGenerationApi,
  type Failure,
  type GeneratedImagesApi,
  type ImageGenerationApi,
} from '../api';
import { attempt } from '../save';
import { useRuns } from '../scope/useRuns';

interface State {
  images: GeneratedImage[];
  limit: ImageGenerationLimit | undefined;
  error?: string | undefined;
}

export interface GeneratedImages extends State {
  reload(): Promise<void>;
  setStatus(image: GeneratedImage, status: GeneratedImageStatus): Promise<void>;
  remove(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  purge(id: string): Promise<void>;
  clearLimit(): Promise<void>;
}

export const NO_GENERATED_IMAGES: GeneratedImages = {
  images: [],
  limit: undefined,
  reload: async () => undefined,
  setStatus: async () => undefined,
  remove: async () => undefined,
  restore: async () => undefined,
  purge: async () => undefined,
  clearLimit: async () => undefined,
};

export function useGeneratedImages(
  homeId: string,
  onChanged: () => Promise<void>,
  api: GeneratedImagesApi = generatedImagesApi,
  generation: ImageGenerationApi = imageGenerationApi,
): GeneratedImages {
  const [state, setState] = useState<State>({ images: [], limit: undefined });

  const reloads = useRuns();
  const reload = useCallback(async () => {
    const turn = reloads.start();
    try {
      const [images, limit] = await Promise.all([api.list(homeId), generation.get()]);
      if (!turn.ended) setState({ images, limit });
    } catch (err) {
      if (!turn.ended) setState((s) => ({ ...s, error: (err as Error).message }));
    }
  }, [api, generation, homeId, reloads]);
  useEffect(() => {
    void reload();
  }, [reload]);

  return useMemo(() => {
    const settle = async (saving: Promise<{ failure?: Failure }>) => {
      const { failure } = await saving;
      await Promise.all([reload(), onChanged()]);
      if (failure) setState((s) => ({ ...s, error: failure.message }));
    };
    return {
      ...state,
      reload,
      setStatus: (image, status) =>
        settle(attempt(() => api.setStatus(image.id, image.version, status))),
      remove: (id) => settle(attempt(() => api.remove(id))),
      restore: (id) => settle(attempt(() => api.restore(id))),
      purge: (id) => settle(attempt(() => api.purge(id))),
      clearLimit: () => settle(attempt(() => generation.clear())),
    };
  }, [api, generation, onChanged, reload, state]);
}
