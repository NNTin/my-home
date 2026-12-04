import { useEffect, useRef, useState } from 'react';
import { SkButton } from '../hud/SkButton';
import { SkPanel } from '../hud/SkPanel';
import { inScope } from '../scope/scope';

type Connect = typeof import('../connect-page/ConnectPage');

export function ConnectAiPanel({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLSpanElement>(null);
  const [chunk, setChunk] = useState<Connect | 'failed'>();
  const finish = () => {
    const shown = dialog.current;
    if (shown?.open) shown.close();
    onClose();
  };
  useEffect(
    () =>
      inScope(async (scope) => {
        let loaded: Connect | 'failed';
        try {
          loaded = await import('../connect-page/ConnectPage');
        } catch {
          loaded = 'failed';
        }
        if (!scope.ended) setChunk(loaded);
      }),
    [],
  );
  useEffect(() => {
    const shown = dialog.current;
    if (!shown) return;
    if (!shown.open) shown.showModal();
    close.current?.querySelector<HTMLElement>('sakuga-button, button')?.focus();
    return () => {
      if (shown.open) shown.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="connect-dialog"
      aria-label="Connect AI"
      onCancel={(e) => {
        e.preventDefault();
        finish();
      }}
      onClose={onClose}
    >
      <SkPanel className="connect-panel" label="Connect AI" scrollEffects>
        <header className="connect-panel-head">
          <h1>Connect AI</h1>
          <span ref={close}>
            <SkButton size="compact" variant="secondary" onClick={finish}>
              Close
            </SkButton>
          </span>
        </header>
        {chunk === undefined ? (
          <p className="connect-panel-note" role="status">
            Loading Connect AI…
          </p>
        ) : chunk === 'failed' ? (
          <p className="connect-panel-note" role="alert">
            Connect AI could not be loaded. Close this and try again, or reload the page.
          </p>
        ) : (
          <chunk.ConnectContent />
        )}
      </SkPanel>
    </dialog>
  );
}
