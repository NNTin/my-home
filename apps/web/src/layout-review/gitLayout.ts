import type { HomeModel } from '@my-home/shared';
import type { LayoutBaseline } from '@my-home/shared/layout';
import { fetchHome, placementsApi } from '../api';
import { layoutApi } from '../api/layout';
import { attempt, savedOrThrow } from '../save';
import type { Scope } from '../scope/scope';

export const RETURN_TO_GIT = {
  title: 'Return this home to its layout in git?',
  detail:
    'The layout accepted in the app is dropped, the home follows home.json again, and proposals still waiting are rejected.',
  confirm: 'Return to the git layout',
};

export async function refreshed(homeId: string, scope: Scope, withModel: boolean) {
  const [model, { items }, saved] = await Promise.all([
    withModel ? fetchHome(homeId, scope.signal) : undefined,
    placementsApi.list(homeId, scope.signal),
    layoutApi.get(homeId, scope.signal),
  ]);
  return { model, items, saved };
}

export type Refreshed = Awaited<ReturnType<typeof refreshed>>;

export async function backToGit(homeId: string, scope: Scope): Promise<Refreshed> {
  savedOrThrow(await attempt(() => layoutApi.returnToGit(homeId, scope.signal)));
  return refreshed(homeId, scope, true);
}

export function levelIn(baseline: LayoutBaseline | undefined, floor: string) {
  const levels: HomeModel['levels'] = baseline?.model.levels ?? [];
  return levels.find(({ id }) => id === floor)?.id ?? levels[0]?.id ?? '';
}
