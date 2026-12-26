import { inScope } from '../scope/scope';
import type { ListOpeningOverridesResponse } from '@my-home/shared';
import { useEffect, useState } from 'react';
import { openingOverridesApi, type OpeningOverridesApi } from '../api';
import { firstOverrides, type KnownOverrides, type OverrideMap } from './firstLoad';

export type { OverrideMap };

const EMPTY: OverrideMap = new Map();

export function knownOverrides(items: ListOpeningOverridesResponse['items']): KnownOverrides {
  const entries = items.map((o) => [o.useId, o.params] as const);
  return { key: JSON.stringify(entries), map: new Map(entries) };
}

export function useOpeningOverrides(
  homeId: string,
  visibleAgain: number,
  api: OpeningOverridesApi = openingOverridesApi,
): OverrideMap {
  const [first] = useState(() => firstOverrides(homeId));
  const [overrides, setOverrides] = useState<KnownOverrides>(first ?? { key: '[]', map: EMPTY });
  useEffect(() => {
    if (first && visibleAgain === 0) return;
    return inScope(async (scope) => {
      try {
        const { items } = await api.list(homeId, scope.signal);
        if (scope.ended) return;
        const next = knownOverrides(items);
        setOverrides((current) => (current.key === next.key ? current : next));
      } catch {
        return;
      }
    });
  }, [api, first, homeId, visibleAgain]);
  return overrides.map;
}
