import { SkButton } from '../hud/SkButton';
import { describeKept } from '../placements/outbox';
import type { SyncView } from '../placements/sync';

export function SyncNotes({ sync }: { sync: SyncView }) {
  return (
    <>
      {sync.restored && sync.status !== 'saved' && (
        <p className="note">Restored unsaved changes from this browser.</p>
      )}
      {sync.status === 'conflict' && (
        <p className="conflict" role="alert">
          Changed elsewhere (by an agent or another tab), reloaded:{' '}
          {sync.changedElsewhere?.join(', ')}
        </p>
      )}
      {sync.kept && (
        <div className="conflict" role="alert" aria-label="Changes not replayed">
          <p>
            Unsaved changes from an older version of this page could not be replayed. Make them
            again, then dismiss them:
          </p>
          <ul>
            {sync.kept.map((kept, k) => (
              <li key={k}>
                {describeKept(kept)}
                <details>
                  <summary>Stored change</summary>
                  <pre>{JSON.stringify(kept.op, null, 2)}</pre>
                </details>
              </li>
            ))}
          </ul>
          <SkButton size="compact" variant="secondary" onClick={sync.dismissKept}>
            Dismiss
          </SkButton>
        </div>
      )}
    </>
  );
}
