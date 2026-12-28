import type { HistoryEntry, StoredUseState } from '@my-home/shared';

export type FakeHistoryEntry = Omit<
  HistoryEntry,
  'useKind' | 'action' | 'actor' | 'actorSource' | 'before' | 'after'
> & {
  useKind: string;
  action: string;
  actor: string;
  actorSource: string;
  before: StoredUseState | null;
  after: StoredUseState | null;
};

const SCALARS = [
  'name',
  'levelId',
  'roomId',
  'position',
  'rotationY',
  'mounting',
  'elevation',
  'removed',
] as const;
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const recorded = (e: Pick<FakeHistoryEntry, 'before' | 'after'>) => {
  if (!e.after) throw new Error('a fake history entry without an after');
  return { before: e.before ?? { ...e.after, removed: true }, after: e.after };
};

export const changed = (e: Pick<FakeHistoryEntry, 'before' | 'after'>) => {
  const { before, after } = recorded(e);
  const keys = new Set([...Object.keys(before.params), ...Object.keys(after.params)]);
  return [
    ...SCALARS.filter((f) => after[f] !== undefined && !sameJson(before[f], after[f])),
    ...[...keys].filter((k) => before.params[k] !== after.params[k]).map((k) => `params.${k}`),
  ];
};

const read = (state: StoredUseState, field: string) =>
  field.startsWith('params.')
    ? state.params[field.slice(7)]
    : (state as Record<string, unknown>)[field];

export const readJson = (state: StoredUseState, field: string) =>
  JSON.stringify(read(state, field));

export const undoTarget = (e: FakeHistoryEntry, current: StoredUseState): StoredUseState => {
  const { before } = recorded(e);
  const target = { ...current, params: { ...current.params } };
  for (const field of changed(e)) {
    const value = read(before, field);
    if (field.startsWith('params.')) {
      if (value === undefined) delete target.params[field.slice(7)];
      else target.params[field.slice(7)] = value as string | number;
    } else (target as Record<string, unknown>)[field] = value;
  }
  return target;
};
