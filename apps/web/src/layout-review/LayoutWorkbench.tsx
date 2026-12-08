import type { HomeModel } from '@my-home/shared';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SkButton } from '../hud/SkButton';
import { SkCheckbox } from '../hud/SkCheckbox';
import { SkIconButton } from '../hud/SkIconButton';
import { chunkLoaded } from '../published/states';
import { featureKey, featuresOn, LayoutFields, LayoutFloor } from './LayoutFields';
import { LayoutPlan } from './LayoutPlan';
import { LayoutScene } from './LayoutScene';
import { sharedLayoutCamera } from './layoutCamera';
import { useLayoutDraft, type WorkbenchProps } from './useLayoutDraft';
import './layout-review.css';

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
  const draft = useLayoutDraft(props);
  const { before, after, baseline, selected, setFloor, review, busy, error, uncertain } = draft;
  const preview = useDeferredValue(after);
  const link = useMemo(() => baseline && cameraFor(baseline.model, selected), [baseline, selected]);
  if (!mode) return null;
  const hasChanges = draft.dirty || props.placementEdits.length > 0;
  const close = () => {
    if (!busy) onMode(undefined);
  };
  return (
    <LayoutDialog close={close}>
      <header className="layout-header">
        <h2 id="layout-title">{review ? 'Review layout changes' : 'Edit layout'}</h2>
      </header>
      <LayoutFeedback error={error} busy={busy} uncertain={uncertain} />
      {before && after && link && (
        <div className={`layout-workspace ${review ? 'layout-comparison' : 'layout-editor'}`}>
          {review ? (
            <LayoutScene
              label="Before"
              model={before}
              floor={selected}
              items={props.beforeItems}
              overrides={props.overrides}
              link={link}
            />
          ) : (
            <LayoutSidebar draft={draft} model={after} framing={draft.staged ?? before} />
          )}
          <LayoutScene
            label={review ? 'After' : 'Draft'}
            model={review ? after : (preview ?? after)}
            floor={selected}
            items={props.afterItems}
            overrides={props.overrides}
            link={link}
          />
          <LayoutHud
            levels={before.levels}
            floor={selected}
            onFloor={setFloor}
            onReset={link.reset}
            busy={busy}
            close={close}
          />
        </div>
      )}
      <footer className="layout-footer">
        {review ? (
          <ReviewActions draft={draft} hasChanges={hasChanges} onEdit={() => onMode('edit')} />
        ) : (
          <EditActions draft={draft} hasChanges={hasChanges} onReview={() => onMode('review')} />
        )}
        {!baseline && error && (
          <SkButton disabled={busy} onClick={draft.reload}>
            Refresh saved layout
          </SkButton>
        )}
        {!link && (
          <SkButton disabled={busy} onClick={close}>
            Back to viewer
          </SkButton>
        )}
      </footer>
    </LayoutDialog>
  );
}

type Draft = ReturnType<typeof useLayoutDraft>;

function LayoutSidebar({
  draft,
  model,
  framing,
}: {
  draft: Draft;
  model: HomeModel;
  framing: HomeModel;
}) {
  const [selected, setSelected] = useState('');
  const features = featuresOn(model, draft.selected);
  const feature = features.find((item) => featureKey(item) === selected) ?? features[0];
  return (
    <div className="layout-plan-pane">
      <LayoutPlan
        key={draft.selected}
        model={model}
        framing={framing}
        floor={draft.selected}
        selected={feature ? featureKey(feature) : ''}
        disabled={draft.busy}
        onSelect={setSelected}
        check={draft.check}
        onPreview={draft.previewDrag}
        onCommit={draft.commitDrag}
      />
      <details className="layout-sidebar">
        <summary>Dimensions and AR import</summary>
        <LayoutFields
          model={model}
          floor={draft.selected}
          features={features}
          feature={feature}
          onSelect={setSelected}
          onApply={draft.apply}
        />
        <label className="layout-scan-file">
          Load AR proposal
          <input
            type="file"
            accept=".json,application/json"
            disabled={draft.busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) draft.importScan(file);
            }}
          />
        </label>
      </details>
    </div>
  );
}

function ReviewActions({
  draft,
  hasChanges,
  onEdit,
}: {
  draft: Draft;
  hasChanges: boolean;
  onEdit(): void;
}) {
  const [manage, setManage] = useState(false);
  const { reviewed, busy, uncertain, baseline, dirty } = draft;
  const needsManage = dirty && baseline?.managed === false;
  const canAccept = Boolean(reviewed && (!needsManage || manage) && !uncertain && !busy);
  return (
    <>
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
        <SkButton disabled={busy} onClick={onEdit}>
          Continue editing
        </SkButton>
        {draft.error && baseline && (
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
    <div>
      {error && (
        <p className="layout-feedback" role="alert">
          {error}
        </p>
      )}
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

function LayoutDialog({ children, close }: { children: ReactNode; close(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="layout-workbench"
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

function LayoutHud({
  levels,
  floor,
  onFloor,
  onReset,
  busy,
  close,
}: {
  levels: HomeModel['levels'];
  floor: string;
  onFloor(id: string): void;
  onReset(): void;
  busy: boolean;
  close(): void;
}) {
  return (
    <>
      <div className="hud-corner layout-hud-floor">
        <LayoutFloor levels={levels} floor={floor} onFloor={onFloor} />
      </div>
      <div className="hud-corner layout-hud-view" role="toolbar" aria-label="View">
        <SkIconButton
          size="compact"
          appearance="clear"
          tone="dark"
          backing
          icon="reset"
          label="Reset view"
          onClick={onReset}
        />
        <SkIconButton
          size="compact"
          appearance="clear"
          tone="dark"
          backing
          icon="close"
          label="Back to viewer"
          disabled={busy}
          onClick={close}
        />
      </div>
    </>
  );
}
