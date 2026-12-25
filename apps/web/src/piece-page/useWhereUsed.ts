import { isPlacedKind, type CatalogType, type HomeSummary, type ModelId } from '@my-home/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { inScope } from '../scope/scope';
import { fetchHome, fetchHomes, photosApi, placementsApi, usesApi } from '../api';
import type { HomeData } from './uses';
import { failed, type Problem } from '../problem/problem';

export type WhereUsedState =
  | { status: 'loading' }
  | { status: 'error'; problem: Problem }
  | { status: 'ready'; homes: HomeData[] };

const STALE =
  'Saved, but the list could not be refreshed: it may be out of date. Reload the page to see the latest.';

async function loadHome(type: CatalogType | ModelId, home: HomeSummary, signal?: AbortSignal) {
  try {
    if (typeof type === 'string') {
      const [photos, requests] = await Promise.all([
        photosApi.list(home.id, signal),
        photosApi.requests(home.id, signal),
      ]);
      return {
        home,
        model: undefined,
        uses: [],
        placements: [],
        photos: photos.items,
        requests: requests.items,
      } satisfies HomeData;
    }
    const [model, uses, placements, photos, requests] = await Promise.all([
      fetchHome(home.id, signal),
      usesApi.list(home.id, type.id, signal),
      isPlacedKind(type) ? placementsApi.list(home.id, signal) : { items: [] },
      photosApi.list(home.id, signal),
      photosApi.requests(home.id, signal),
    ]);
    return {
      home,
      model,
      uses: uses.items,
      placements: placements.items,
      photos: photos.items,
      requests: requests.items,
    } satisfies HomeData;
  } catch (err) {
    if (signal?.aborted) throw err;
    return {
      home,
      model: undefined,
      uses: [],
      placements: [],
      photos: [],
      requests: [],
      error: failed(`The uses in ${home.name} could not be loaded.`, err),
    } satisfies HomeData;
  }
}

export function useWhereUsed(type: CatalogType | ModelId) {
  const [state, setState] = useState<WhereUsedState>({ status: 'loading' });

  useEffect(
    () =>
      inScope(async (scope) => {
        const { signal } = scope;
        try {
          const { items } = await fetchHomes(signal);
          const homes = await Promise.all(items.map((home) => loadHome(type, home, signal)));
          if (!scope.ended) setState({ status: 'ready', homes });
        } catch (err) {
          if (!scope.ended)
            setState({ status: 'error', problem: failed('The uses could not be loaded.', err) });
        }
      }),
    [type],
  );

  const turns = useRef(new Map<string, number>());
  const reload = useCallback(
    async (homeId: string) => {
      const turn = (turns.current.get(homeId) ?? 0) + 1;
      turns.current.set(homeId, turn);
      const current = state.status === 'ready' ? state.homes : [];
      const home = current.find((h) => h.home.id === homeId)?.home;
      if (!home) return false;
      const fresh = await loadHome(type, home);
      if (turns.current.get(homeId) !== turn) return fresh.error === undefined;
      setState((s) =>
        s.status === 'ready'
          ? {
              ...s,
              homes: s.homes.map((h) => {
                if (h.home.id !== homeId) return h;
                if (fresh.error !== undefined && h.error === undefined) {
                  return { ...h, notice: { ...fresh.error, sentence: STALE } };
                }
                return fresh;
              }),
            }
          : s,
      );
      return fresh.error === undefined;
    },
    [state, type],
  );

  return { state, reload };
}
