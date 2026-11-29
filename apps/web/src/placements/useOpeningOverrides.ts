import { inScope } from '../scope/scope';
import type { ParamValues } from '@my-home/shared';
import { useEffect, useState } from 'react';
import { openingOverridesApi, type OpeningOverridesApi } from '../api';

export type OverrideMap = ReadonlyMap<string, ParamValues>;

const EMPTY: OverrideMap = new Map();

export function useOpeningOverrides(
  homeId: string,
  visibleAgain: number,
  api: OpeningOverridesApi = openingOverridesApi,
): OverrideMap {
  const [overrides, setOverrides] = useState<{ key: string; map: OverrideMap }>({
    key: '[]',
    map: EMPTY,
  });
  useEffect(
    () =>
      inScope(async (scope) => {
        try {
          const { items } = await api.list(homeId, scope.signal);
          if (scope.ended) return;
          const entries = items.map((o) => [o.useId, o.params] as const);
          const key = JSON.stringify(entries);
          setOverrides((current) =>
            current.key === key ? current : { key, map: new Map(entries) },
          );
        } catch {
          return;
        }
      }),
    [api, homeId, visibleAgain],
  );
  return overrides.map;
}
