import { holdGeometryDraft } from '../editMode/geometryDraft';
import type { HomeModel } from '@my-home/shared';
import { lazy, Suspense, useEffect, useState } from 'react';
import { SkButton } from '../hud/SkButton';
import type { OverrideMap } from '../placements/useOpeningOverrides';
import type { PlacementsController } from '../placements/usePlacements';
import { inScope } from '../scope/scope';
import { guardUnsavedEdits } from '../routing/navigationGuard';
import type { WorkbenchMode } from '../editMode/editMode';
import { takeStoredProposal } from '../routing/layoutProposalRequested';

const LayoutWorkbench = lazy(() => import('../layout-review/LayoutWorkbench'));

export interface LayoutEditProps {
  homeId: string;
  floor?: string | undefined;
  placements: PlacementsController;
  overrides: OverrideMap;
  onSaved?: ((model: HomeModel) => void) | undefined;
}

export function useLayoutEditEntry(
  { homeId, floor, placements, overrides, onSaved }: LayoutEditProps,
  tone: 'dark' | 'light',
) {
  const [stored] = useState(takeStoredProposal);
  const [started, setStarted] = useState(Boolean(stored));
  const [mode, setMode] = useState<WorkbenchMode | undefined>(stored ? 'review' : undefined);
  const [geometryDirty, setGeometryDirty] = useState(false);
  const placementEdits = placements.changes();
  const dirty = geometryDirty || placementEdits.length > 0;
  useEffect(() => {
    holdGeometryDraft(geometryDirty);
    return () => holdGeometryDraft(false);
  }, [geometryDirty]);
  const open = (next: WorkbenchMode) => {
    setStarted(true);
    setMode(next);
  };
  useEffect(() => {
    if (!dirty) return;
    return inScope((scope) => {
      const showReview = () => {
        setStarted(true);
        setMode('review');
      };
      scope.onEnd(guardUnsavedEdits(showReview));
      scope.listen(window, 'beforeunload', (event) => {
        event.preventDefault();
        event.returnValue = true;
      });
      const { href } = window.location;
      const state: unknown = window.history.state;
      scope.listen(
        window,
        'popstate',
        (event) => {
          if (window.location.pathname === new URL(href).pathname) return;
          window.history.pushState(state, '', href);
          event.stopImmediatePropagation();
          showReview();
        },
        { capture: true },
      );
    });
  }, [dirty]);
  const buttons = (
    <>
      <SkButton
        size="compact"
        appearance="clear"
        tone={tone}
        backing
        disabled={placements.loading}
        onClick={() => open('edit')}
      >
        Edit layout
      </SkButton>
      {dirty && (
        <SkButton size="compact" variant="primary" onClick={() => open('review')}>
          Review unsaved changes
        </SkButton>
      )}
    </>
  );
  const workbench = (
    <Suspense
      fallback={
        <div className="layout-edit-loading" role="status">
          Opening layout editor…
        </div>
      }
    >
      {started && !placements.loading && (
        <LayoutWorkbench
          homeId={homeId}
          initialFloor={floor}
          mode={mode}
          onMode={setMode}
          placementEdits={placementEdits}
          beforeItems={placements.before()}
          savedVersions={placements.versions()}
          afterItems={placements.editor.items}
          overrides={overrides}
          onDirty={setGeometryDirty}
          onAccept={(model, items, created) => {
            if (model) onSaved?.(model);
            placements.receive(items, created);
          }}
          onRebase={placements.rebase}
          onReject={placements.discard}
          storedProposal={stored}
        />
      )}
    </Suspense>
  );
  return { buttons, workbench };
}
