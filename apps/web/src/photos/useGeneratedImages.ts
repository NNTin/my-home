import type { GeneratedImage, ImageGenerationLimit } from '@my-home/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  generatedImagesApi,
  imageGenerationApi,
  type GeneratedImagesApi,
  type ImageGenerationApi,
} from '../api';
import { attempt, type Outcome } from '../save';
import { loadingGone } from '../loading/loading';
import {
  forgetStoreTextures,
  serveStoreTextures,
  storeTexturesFailed,
} from '../finishes/storeTextures';
import { useRuns } from '../scope/useRuns';
import { failed, type Problem } from '../problem/problem';

interface State {
  images: GeneratedImage[];
  limit: ImageGenerationLimit | undefined;
  error?: Problem | undefined;
}

export interface GeneratedImages extends State {
  reload(): Promise<void>;
  remove(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  purge(id: string): Promise<void>;
  clearLimit(): Promise<void>;
}

export const NO_GENERATED_IMAGES: GeneratedImages = {
  images: [],
  limit: undefined,
  reload: async () => undefined,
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
      await loadingGone();
      if (turn.ended) return;
      const [listed, limited] = await Promise.allSettled([api.list(homeId), generation.get()]);
      if (turn.ended) return;
      if (listed.status === 'rejected') {
        storeTexturesFailed();
        throw listed.reason;
      }
      serveStoreTextures(listed.value);
      if (limited.status === 'rejected') throw limited.reason;
      setState({ images: listed.value, limit: limited.value });
    } catch (err) {
      if (turn.ended) return;
      setState((s) => ({
        ...s,
        error: failed('The generated images could not be loaded.', err),
      }));
    }
  }, [api, generation, homeId, reloads]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => forgetStoreTextures, [homeId]);

  return useMemo(() => {
    const settle = async (saving: Promise<Outcome<unknown>>) => {
      const { failure } = await saving;
      await Promise.all([reload(), onChanged()]);
      if (failure)
        setState((s) => ({
          ...s,
          error: failed('The change to the generated images was not saved.', failure),
        }));
    };
    return {
      ...state,
      reload,
      remove: (id) => settle(attempt(() => api.remove(id))),
      restore: (id) => settle(attempt(() => api.restore(id))),
      purge: (id) => settle(attempt(() => api.purge(id))),
      clearLimit: () => settle(attempt(() => generation.clear())),
    };
  }, [api, generation, onChanged, reload, state]);
}
