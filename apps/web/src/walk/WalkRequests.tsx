import type { PhotoRequest } from '@my-home/shared';
import { SkButton } from '../hud/SkButton';
import { SkIconButton } from '../hud/SkIconButton';

interface Props {
  open: PhotoRequest[];
  chosenId: string | undefined;
  onGoTo: ((request: PhotoRequest) => void) | undefined;
  onChoose(requestId: string | undefined): void;
  onClose(): void;
}

export function WalkRequests({ open, chosenId, onGoTo, onChoose, onClose }: Props) {
  return (
    <section className="walk-requests" aria-label="Photo requests">
      <div className="walk-requests-head">
        <strong>Photo requests ({open.length})</strong>
        <SkIconButton size="compact" icon="close" label="Close photo requests" onClick={onClose} />
      </div>
      <ul aria-label="Open photo requests">
        {open.map((r) => (
          <li key={r.id}>
            <p>
              <strong>{r.reason}</strong>
            </p>
            <p className="hint">{r.roomName ?? r.roomId ?? 'Anywhere'}</p>
            <div className="capture-actions">
              {r.position && onGoTo && (
                <SkButton
                  size="compact"
                  variant="secondary"
                  onClick={() => {
                    onGoTo(r);
                    onChoose(r.id);
                    onClose();
                  }}
                >
                  Go there
                </SkButton>
              )}
              <SkButton
                size="compact"
                variant="secondary"
                pressed={chosenId === r.id}
                onClick={() => onChoose(chosenId === r.id ? undefined : r.id)}
              >
                {chosenId === r.id ? 'Answering this' : 'Answer this'}
              </SkButton>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
