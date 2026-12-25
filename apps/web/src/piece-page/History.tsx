import { isSeedChange, type HistoryEntry } from '@my-home/shared';
import { useEffect, useState } from 'react';
import { inScope } from '../scope/scope';
import { usesApi } from '../api';
import { attempt } from '../save';
import { SkButton } from '../hud/SkButton';
import { failed, problem, type Problem } from '../problem/problem';
import { ProblemNote } from '../problem/ProblemNote';

const ACTORS = { owner: 'You', agent: 'Agent', system: 'System' } as const;
const BY = { owner: 'you', agent: 'an agent', system: 'the system' } as const;
const ACTIONS = {
  create: 'placed',
  update: 'changed',
  remove: 'moved to the trash',
  restore: 'restored',
  undo: 'undone',
  import: 'imported',
} as const;

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 86_400],
  ['month', 30 * 86_400],
  ['week', 7 * 86_400],
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
];

export function relativeTime(iso: string, now = Date.now()): string {
  const seconds = Math.round((Date.parse(iso) - now) / 1000);
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return format.format(0, 'second');
}

const labelOf = (labels: Readonly<Record<string, string>>, key: string): string =>
  Object.entries(labels).find(([k]) => k === key)?.[1] ?? key;

const exactTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

function Who({ entry }: { entry: HistoryEntry }) {
  if (isSeedChange(entry)) {
    return (
      <span className="history-who" title={entry.actorName ?? undefined}>
        Seed from git
      </span>
    );
  }
  return (
    <span className="history-who">
      {labelOf(ACTORS, entry.actor)}
      {entry.actorSource !== 'identity' && (
        <span
          className="declared"
          title={
            entry.actorSource === 'declared'
              ? 'Declared by the client, not from the sign-on'
              : 'Not known: recorded as the owner'
          }
        >
          {' '}
          ({entry.actorSource})
        </span>
      )}
    </span>
  );
}

const whatOf = (entry: HistoryEntry) =>
  entry.changes.length > 0
    ? entry.changes.map((c) => c.text).join(', ')
    : labelOf(ACTIONS, entry.action);

export function History({
  homeId,
  useId,
  refreshKey,
  onUndone,
  canUndo = true,
}: {
  homeId: string;
  useId: string;
  refreshKey: string;
  onUndone(): Promise<unknown>;
  canUndo?: boolean;
}) {
  const [entries, setEntries] = useState<HistoryEntry[]>();
  const [error, setError] = useState<Problem>();
  const [undoError, setUndoError] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [turn, setTurn] = useState(0);

  useEffect(
    () =>
      inScope(async (scope) => {
        try {
          const { items } = await usesApi.history(homeId, useId, scope.signal);
          if (scope.ended) return;
          setEntries(items);
          setError(undefined);
        } catch (err) {
          if (!scope.ended) setError(failed('The history could not be loaded.', err));
        }
      }),
    [homeId, useId, refreshKey, turn],
  );

  const undo = async (entry: HistoryEntry) => {
    setBusy(true);
    setUndoError(undefined);
    const { failure } = await attempt(async () => {
      await usesApi.undo(homeId, useId, entry.id);
      await onUndone();
    });
    if (failure) {
      setUndoError(
        failure.kind === 'conflict' && failure.currentVersion !== undefined
          ? problem(
              failure.conflicts.includes('already undone')
                ? 'Already undone.'
                : 'Changed again later: undo the later change first.',
            )
          : failed('The change could not be undone.', failure),
      );
    }
    setBusy(false);
    setTurn((t) => t + 1);
  };

  const byId = new Map(entries?.map((e) => [e.id, e]));
  return (
    <section className="use-history" aria-label="History">
      {error && <ProblemNote problem={error} className="error" />}
      {undoError && <ProblemNote problem={undoError} className="error" />}
      {entries === undefined && !error && <p>Loading the history…</p>}
      {entries?.length === 0 && <p>No changes yet: the use has its type's defaults.</p>}
      {entries && entries.length > 0 && (
        <ol className="history-list">
          {entries.map((entry) => {
            const undoneBy = entry.undoneById ? byId.get(entry.undoneById) : undefined;
            return (
              <li key={entry.id} className={entry.undoneById ? 'undone' : undefined}>
                <time dateTime={entry.at} title={exactTime(entry.at)}>
                  {relativeTime(entry.at)}
                </time>{' '}
                · <Who entry={entry} /> ·{' '}
                <span className="history-what">
                  {entry.undoneById ? <s>{whatOf(entry)}</s> : whatOf(entry)}
                  {entry.action === 'undo' && entry.changes.length > 0 && ' (undo)'}
                </span>
                {entry.undoneById && (
                  <span className="history-undone">
                    {' '}
                    undone
                    {undoneBy &&
                      ` by ${isSeedChange(undoneBy) ? 'the seed from git' : labelOf(BY, undoneBy.actor)} at ${exactTime(undoneBy.at)}`}
                  </span>
                )}
                {entry.canUndo && canUndo && (
                  <SkButton
                    size="compact"
                    variant="secondary"
                    className="history-undo"
                    disabled={busy}
                    aria-label={`Undo: ${whatOf(entry)}`}
                    onClick={() => void undo(entry)}
                  >
                    Undo
                  </SkButton>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
