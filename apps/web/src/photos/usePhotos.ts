import type { Photo, PhotoRequest, TrashResponse, UpdatePhotoBody } from '@my-home/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRuns } from '../scope/useRuns';
import { photosApi, type PhotosApi } from '../api';

export interface PhotosState {
  photos: Photo[];
  requests: PhotoRequest[];
  trash: TrashResponse | undefined;
  error?: string | undefined;
}

export interface Photos extends PhotosState {
  savingTags: ReadonlySet<string>;
  reload(): Promise<void>;
  update(id: string, body: UpdatePhotoBody): Promise<void>;
  undoPose(id: string, changeId: string): Promise<void>;
  remove(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  purge(id: string): Promise<void>;
  cancelRequest(id: string): Promise<void>;
  reopenRequest(id: string): Promise<void>;
  removeRequest(id: string): Promise<void>;
  restoreRequest(id: string): Promise<void>;
  purgeRequest(id: string): Promise<void>;
  emptyTrash(): Promise<void>;
}

export function usePhotos(homeId: string, api: PhotosApi = photosApi): Photos {
  const [state, setState] = useState<PhotosState>({ photos: [], requests: [], trash: undefined });
  const tagWrites = useRef(new Set<string>());
  const [savingTags, setSavingTags] = useState<ReadonlySet<string>>(new Set());

  const reloads = useRuns();
  const reload = useCallback(async () => {
    const turn = reloads.start();
    try {
      const [photos, requests, trash] = await Promise.all([
        api.list(homeId),
        api.requests(homeId),
        api.trash(homeId),
      ]);
      if (!turn.ended) setState({ photos: photos.items, requests: requests.items, trash });
    } catch (err) {
      if (!turn.ended) setState((s) => ({ ...s, error: (err as Error).message }));
    }
  }, [api, homeId, reloads]);
  useEffect(() => {
    void reload();
  }, [reload]);

  return useMemo(() => {
    const run = (action: () => Promise<unknown>) => async () => {
      let error: string | undefined;
      try {
        await action();
      } catch (err) {
        error = (err as Error).message;
      }
      await reload();
      if (error !== undefined) setState((s) => ({ ...s, error }));
    };
    return {
      ...state,
      savingTags,
      reload,
      update: async (id, body) => {
        if (body.tags === undefined) return run(() => api.update(id, body))();
        if (tagWrites.current.has(id)) return;
        tagWrites.current.add(id);
        setSavingTags(new Set(tagWrites.current));
        try {
          await run(async () => {
            const saved = await api.update(id, body);
            reloads.end();
            setState((s) => ({
              ...s,
              photos: s.photos.map((p) => (p.id === id ? { ...p, tags: saved.tags } : p)),
            }));
          })();
        } finally {
          tagWrites.current.delete(id);
          setSavingTags(new Set(tagWrites.current));
        }
      },
      undoPose: (id, changeId) => run(() => api.undoPose(id, changeId))(),
      remove: (id) => run(() => api.remove(id))(),
      restore: (id) => run(() => api.restore(id))(),
      purge: (id) => run(() => api.purge(id))(),
      cancelRequest: (id) => run(() => api.cancelRequest(id))(),
      reopenRequest: (id) => run(() => api.reopenRequest(id))(),
      removeRequest: (id) => run(() => api.removeRequest(id))(),
      restoreRequest: (id) => run(() => api.restoreRequest(id))(),
      purgeRequest: (id) => run(() => api.purgeRequest(id))(),
      emptyTrash: run(() => api.emptyTrash(homeId)),
    };
  }, [api, homeId, reload, reloads, savingTags, state]);
}
