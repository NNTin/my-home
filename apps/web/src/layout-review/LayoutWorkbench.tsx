import { SavingTag } from '../hud/SavingTag';
import type { HomeModel } from '@my-home/shared';
import { ArEvidence } from './ArEvidence';
import { RETURN_TO_GIT } from './gitLayout';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { onYes } from '../hud/ask';
import { SkClose } from '../hud/SkClose';
import { SkButton } from '../hud/SkButton';
import { SkCheckbox } from '../hud/SkCheckbox';
import { chunkLoaded } from '../published/states';
import { useLayoutMode, type LayoutMode } from '../hud/useLayoutMode';
import { LayoutWorkspace } from './LayoutWorkspace';
import { sharedLayoutCamera } from './layoutCamera';
import { useLayoutDraft, type WorkbenchProps } from './useLayoutDraft';
import './layout-review.css';
import { ProblemNote } from '../problem/ProblemNote';

chunkLoaded('LayoutWorkbench');

function cameraFor(model: HomeModel, floor: string) {
  const local = model.rooms
    .filter(({ levelId }) => levelId === floor)
    .flatMap(({ outline }) => outline);
  const points = local.length > 0 ? local : model.building.footprint;
  const xs = points.map(({ x }) => x.value);
  const zs = points.map(({ z }) => z.value);
  const y = model.levels.find(({ id }) => id === floor)?.elevation.value ?? 0;
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const size = Math.max(2, Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
  return sharedLayoutCamera({
    target: [cx, y + 0.3, cz],
    position: [cx + size * 0.42, y + size * 0.9, cz + size * 0.6],
    zoom: 1,
  });
}

export default function LayoutWorkbench(props: WorkbenchProps) {
  const { mode, onMode } = props;
  const layoutMode = useLayoutMode();
  const phone = layoutMode !== 'desktop';
  const draft = useLayoutDraft(props);
  const { before, after, baseline, selected, review, busy, error, uncertain } = draft;
  const preview = useDeferredValue(after);
  const link = useMemo(() => baseline && cameraFor(baseline.model, selected), [baseline, selected]);
  const edited = useRef(false);
  useEffect(() => {
    if (mode !== 'review') edited.current = mode === 'edit';
  }, [mode]);
  if (!mode) return null;
  const thing = review ? 'the review, back to editing' : 'the layout editor';
  const { hasChanges } = draft;
  const close = () => {
    if (busy) return;
    onMode(review && edited.current ? 'edit' : undefined);
  };
  return (
    <LayoutDialog close={close} layoutMode={layoutMode}>
      <header className="layout-header">
        <h2 id="layout-title">{review ? 'Review changes' : 'Edit layout'}</h2>
        <SavingTag way="draft" />
        {!link && <SkClose thing={thing} disabled={busy} onClose={close} />}
      </header>
      <LayoutFeedback error={error} busy={busy} uncertain={uncertain} />
      {before && after && link && (
        <LayoutWorkspace
          draft={draft}
          phone={phone}
          before={before}
          after={review ? after : (preview ?? after)}
          link={link}
          beforeItems={draft.beforeItems}
          afterItems={draft.afterItems}
          overrides={props.overrides}
          close={close}
          closeThing={thing}
        />
      )}
      <footer className="layout-footer">
        {review ? (
          <ReviewActions draft={draft} hasChanges={hasChanges} />
        ) : (
          <EditActions draft={draft} hasChanges={hasChanges} onReview={() => onMode('review')} />
        )}
        {!baseline && error && (
          <SkButton disabled={busy} onClick={draft.reload}>
            Refresh saved layout
          </SkButton>
        )}
      </footer>
    </LayoutDialog>
  );
}

type Draft = ReturnType<typeof useLayoutDraft>;

function ReviewActions({ draft, hasChanges }: { draft: Draft; hasChanges: boolean }) {
  const [manage, setManage] = useState(false);
  const { reviewed, busy, uncertain, baseline, dirty } = draft;
  const needsManage = dirty && baseline?.managed === false;
  const canAccept = Boolean(
    reviewed && (!needsManage || manage) && !uncertain && !busy && !draft.blocked,
  );
  return (
    <>
      <ArEvidence proposal={draft.reviewed} />
      <Consequences draft={draft} />
      {needsManage && (
        <SkCheckbox checked={manage} onChange={setManage} disabled={busy}>
          Save layout revisions in the app for this home
        </SkCheckbox>
      )}
      <div className="layout-actions">
        <SkButton
          variant="primary"
          disabled={!canAccept}
          onClick={() => {
            if (reviewed && canAccept)
              draft.decide({ action: 'accept', version: reviewed.version, manageLayout: manage });
          }}
        >
          Accept changes
        </SkButton>
        <SkButton disabled={busy || !hasChanges} onClick={draft.reject}>
          Reject changes
        </SkButton>
        {draft.newer && baseline && (
          <SkButton disabled={busy} onClick={draft.reload}>
            Refresh saved layout
          </SkButton>
        )}
      </div>
    </>
  );
}

function EditActions({
  draft,
  hasChanges,
  onReview,
}: {
  draft: Draft;
  hasChanges: boolean;
  onReview(): void;
}) {
  return (
    <div className="layout-actions">
      <SkButton
        variant="primary"
        disabled={draft.busy || !draft.baseline || !hasChanges}
        onClick={onReview}
      >
        Review changes
      </SkButton>
      <SkButton disabled={draft.busy || !draft.operations.length} onClick={draft.undo}>
        Undo last layout change
      </SkButton>
      {draft.baseline?.managed && (
        <SkButton
          disabled={draft.busy}
          onClick={() => {
            onYes(RETURN_TO_GIT, () => draft.returnToGit());
          }}
        >
          Return to the git layout
        </SkButton>
      )}
    </div>
  );
}

function Consequences({ draft }: { draft: Draft }) {
  const items = draft.reviewed?.consequences ?? [];
  if (!items.length) return null;
  const shown = items.slice(0, 8);
  return (
    <ul className="layout-consequences" aria-label="What else changes">
      {shown.map((item) => (
        <li key={`${item.operation}:${item.feature}:${item.id}:${item.effect}`}>{item.message}</li>
      ))}
      {items.length > shown.length && <li>and {items.length - shown.length} more</li>}
    </ul>
  );
}

function LayoutFeedback({ error, busy, uncertain }: Pick<Draft, 'error' | 'busy' | 'uncertain'>) {
  return (
    <div className="layout-messages">
      {error && <ProblemNote problem={error} className="layout-feedback" />}
      {busy && (
        <p className="layout-feedback" role="status">
          Checking changes…
        </p>
      )}
      {uncertain && (
        <p className="layout-feedback" role="status">
          The scan needs a confirmed alignment before acceptance.
        </p>
      )}
    </div>
  );
}

function LayoutDialog({
  children,
  close,
  layoutMode,
}: {
  children: ReactNode;
  close(): void;
  layoutMode: LayoutMode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={`layout-workbench${layoutMode === 'desktop' ? '' : ` phone ${layoutMode}`}`}
      aria-labelledby="layout-title"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      {children}
    </dialog>
  );
}
