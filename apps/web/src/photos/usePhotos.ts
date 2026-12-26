import type { Photo, PhotoId, PhotoRequest, TrashResponse, UpdatePhotoBody } from '@my-home/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadingGone } from '../loading/loading';
import { useRuns } from '../scope/useRuns';
import { photosApi, type PhotosApi } from '../api';
import { attempt, type Outcome } from '../save';
import { failed, type Problem } from '../problem/problem';

export interface PhotosState {
  photos: Photo[];
  requests: PhotoRequest[];
  trash: TrashResponse | undefined;
  error?: Problem | undefined;
}

export interface Photos extends PhotosState {
  savingTags: ReadonlySet<string>;
  reload(): Promise<void>;
  update(id: PhotoId, body: UpdatePhotoBody): Promise<void>;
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

async function onceShown<T>(ask: () => Promise<T>): Promise<T> {
  await loadingGone();
  return ask();
}

async function settled(asked: Promise<unknown>): Promise<void> {
  try {
    await asked;
  } catch {
    return;
  }
}

export function usePhotos(homeId: string, api: PhotosApi = photosApi): Photos {
  const [state, setState] = useState<PhotosState>({ photos: [], requests: [], trash: undefined });
  const tagWrites = useRef(new Set<string>());
  const [savingTags, setSavingTags] = useState<ReadonlySet<string>>(new Set());

  const reloads = useRuns();
  const reload = useCallback(async () => {
    const turn = reloads.start();
    try {
      const trashed = onceShown(() => api.trash(homeId));
      void settled(trashed);
      const [photos, requests] = await Promise.all([api.list(homeId), api.requests(homeId)]);
      if (turn.ended) return;
      setState((s) => ({ photos: photos.items, requests: requests.items, trash: s.trash }));
      const trash = await trashed;
      if (!turn.ended) setState((s) => ({ ...s, trash }));
    } catch (err) {
      if (!turn.ended)
        setState((s) => ({ ...s, error: failed('The photos could not be loaded.', err) }));
    }
  }, [api, homeId, reloads]);
  useEffect(() => {
    void reload();
  }, [reload]);

  return useMemo(() => {
    const settle = async (saving: Promise<Outcome<unknown>>) => {
      const { failure } = await saving;
      await reload();
      if (failure)
        setState((s) => ({
          ...s,
          error: failed('The change to the photos was not saved.', failure),
        }));
    };
    return {
      ...state,
      savingTags,
      reload,
      update: async (id, body) => {
        if (body.tags === undefined) return settle(attempt(() => api.update(id, body)));
        if (tagWrites.current.has(id)) return;
        tagWrites.current.add(id);
        setSavingTags(new Set(tagWrites.current));
        await settle(
          attempt(async () => {
            const saved = await api.update(id, body);
            reloads.end();
            setState((s) => ({
              ...s,
              photos: s.photos.map((p) => (p.id === id ? { ...p, tags: saved.tags } : p)),
            }));
          }),
        );
        tagWrites.current.delete(id);
        setSavingTags(new Set(tagWrites.current));
      },
      undoPose: (id, changeId) => settle(attempt(() => api.undoPose(id, changeId))),
      remove: (id) => settle(attempt(() => api.remove(id))),
      restore: (id) => settle(attempt(() => api.restore(id))),
      purge: (id) => settle(attempt(() => api.purge(id))),
      cancelRequest: (id) => settle(attempt(() => api.cancelRequest(id))),
      reopenRequest: (id) => settle(attempt(() => api.reopenRequest(id))),
      removeRequest: (id) => settle(attempt(() => api.removeRequest(id))),
      restoreRequest: (id) => settle(attempt(() => api.restoreRequest(id))),
      purgeRequest: (id) => settle(attempt(() => api.purgeRequest(id))),
      emptyTrash: () => settle(attempt(() => api.emptyTrash(homeId))),
    };
  }, [api, homeId, reload, reloads, savingTags, state]);
}
