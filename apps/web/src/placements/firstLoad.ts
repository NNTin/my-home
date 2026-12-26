import type { ListPlacementsResponse, ParamValues } from '@my-home/shared';

export type OverrideMap = ReadonlyMap<string, ParamValues>;

export interface KnownOverrides {
  key: string;
  map: OverrideMap;
}

export interface FirstLoad {
  homeId: string;
  overrides?: KnownOverrides;
  placements?: Promise<ListPlacementsResponse>;
}

let first: FirstLoad | undefined;

export const keepFirstLoad = (next: FirstLoad | undefined) => {
  first = next;
};

export const firstOverrides = (homeId: string): KnownOverrides | undefined =>
  first?.homeId === homeId ? first.overrides : undefined;

export function firstPlacements(homeId: string): Promise<ListPlacementsResponse> | undefined {
  if (first?.homeId !== homeId) return undefined;
  const { placements } = first;
  delete first.placements;
  return placements;
}
