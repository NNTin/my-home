import { type HomeId, type StateOf, type UseKind } from '@my-home/shared';
import { eq } from 'drizzle-orm';
import { conflict, notFound } from '../core/errors';
import { settingsState, type HomeSettingsStore } from './home-settings';
import {
  conflictText,
  recordHistory,
  undoPlan,
  type HistoryActor,
  type KnownRow,
  type Tx,
} from './history';
import { overrideState, type OpeningOverrideStore } from './opening-overrides';
import { placementState } from './placement-state';
import type { PlacementStore } from './placements';
import {
  history,
  type HomeSettingsRow,
  type OpeningOverrideRow,
  type PlacementRow,
} from './userdata-schema';

export interface RowOf {
  placement: PlacementRow;
  opening: OpeningOverrideRow;
  home: HomeSettingsRow;
}

export interface UseRowStore<K extends UseKind> {
  lockState(
    tx: Tx,
    homeId: HomeId,
    useId: string,
  ): Promise<{ row: RowOf[K]; state: StateOf<K> } | undefined>;
  applyState(
    tx: Tx,
    row: RowOf[K],
    state: StateOf<K>,
    recorded: (tx: Tx, before: RowOf[K] | undefined, after: RowOf[K]) => Promise<unknown>,
  ): Promise<RowOf[K]>;
  stateOf(row: RowOf[K]): StateOf<K>;
}

export type UseRows = { [K in UseKind]: UseRowStore<K> };

export const useRowsOf = (
  placements: PlacementStore,
  overrides: OpeningOverrideStore,
  settings: HomeSettingsStore,
): UseRows => ({
  placement: { ...placements, stateOf: placementState },
  opening: { ...overrides, stateOf: overrideState },
  home: { ...settings, stateOf: settingsState },
});

export async function undoKnown<K extends UseKind>(
  useRows: UseRows,
  tx: Tx,
  homeId: HomeId,
  useId: string,
  entry: KnownRow<K>,
  actor: HistoryActor,
): Promise<string> {
  const store = useRows[entry.useKind];
  const locked = await store.lockState(tx, homeId, useId);
  if (!locked) throw notFound('Use', useId);
  const version = locked.row.version;
  const [undone] = await tx
    .select({ id: history.id })
    .from(history)
    .where(eq(history.undoesId, entry.id));
  if (undone) {
    throw conflict('This change was already undone', {
      currentVersion: version,
      conflicts: ['already undone'],
    });
  }
  const plan = undoPlan(entry.useKind, entry, locked.state);
  if (plan.fields.length === 0) throw conflict('Nothing to undo', { currentVersion: version });
  if (plan.conflicts.length > 0) {
    throw conflict('Changed again later: undo the later change first', {
      currentVersion: version,
      conflicts: plan.conflicts.map(conflictText),
    });
  }
  let recorded: string | undefined;
  await store.applyState(tx, locked.row, plan.target, async (_tx, _before, after) => {
    const row = await recordHistory(tx, {
      homeId,
      useId,
      useKind: entry.useKind,
      action: 'undo',
      actor,
      before: locked.state,
      after: store.stateOf(after),
      undoesId: entry.id,
    });
    recorded = row.id;
  });
  if (recorded === undefined) throw new Error('the undo was not recorded');
  return recorded;
}
