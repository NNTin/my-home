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
