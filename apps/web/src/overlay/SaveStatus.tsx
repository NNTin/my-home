import { useGeometryDraft } from '../editMode/geometryDraft';
import { ALL_SAVED, DRAFT_HELD, SavingTag } from '../hud/SavingTag';
import type { SyncStatus } from '../placements/sync';

const statusText: Record<SyncStatus, string> = {
  saved: ALL_SAVED,
  draft: DRAFT_HELD,
  pending: 'Saving…',
  saving: 'Saving…',
  offline: 'Offline: changes kept in this browser, retrying',
  'signed-out': 'Signed out: changes kept in this browser until you sign in again',
  rejected: 'Not saved: the server refused a change; the item is back as it was',
  conflict: 'Changed elsewhere',
};

export function saveStatusText(status: SyncStatus, geometryDraft: boolean) {
  return status === 'saved' && geometryDraft ? DRAFT_HELD : statusText[status];
}

export function SaveStatus({
  status,
  loading,
  editing,
}: {
  status: SyncStatus;
  loading: boolean;
  editing: boolean;
}) {
  const geometryDraft = useGeometryDraft();
  return (
    <>
      <p className={`save-status ${status}`} role="status">
        {loading ? 'Loading furniture…' : saveStatusText(status, geometryDraft)}
      </p>
      {editing && <SavingTag way="draft" />}
    </>
  );
}
