import type { PhotoRequest } from '@my-home/shared';
import { useLayoutEffect, useRef, useState } from 'react';
import { SkClose } from '../hud/SkClose';
import { SkButton } from '../hud/SkButton';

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
        <SkClose thing="photo requests" onClose={onClose} />
      </div>
      <ul aria-label="Open photo requests">
        {open.map((r) => (
          <li key={r.id}>
            <Reason text={r.reason} />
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

function Reason({ text }: { text: string }) {
  const [more, setMore] = useState(false);
  const [long, setLong] = useState(false);
  const shown = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const reason = shown.current;
    if (!reason || more) return;
    const measure = () => setLong(reason.scrollHeight > reason.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(reason);
    return () => observer.disconnect();
  }, [more, text]);
  return (
    <div className="walk-request-reason">
      <p ref={shown} className={more ? 'reason' : 'reason clamped'}>
        {text}
      </p>
      {(long || more) && (
        <SkButton
          size="compact"
          variant="secondary"
          appearance="clear"
          className="walk-request-more"
          expanded={more}
          onClick={() => setMore(!more)}
        >
          {more ? 'less' : 'more'}
        </SkButton>
      )}
    </div>
  );
}
