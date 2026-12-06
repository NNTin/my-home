import type { HomeModel } from '@my-home/shared';
import { useEffect, useState } from 'react';
import { SkButton } from '../hud/SkButton';
import type { OverrideMap } from '../placements/useOpeningOverrides';
import type { PlacementsController } from '../placements/usePlacements';
import { inScope } from '../scope/scope';
import { guardUnsavedEdits } from '../routing/navigationGuard';
import LayoutWorkbench from './LayoutWorkbench';
import type { WorkbenchMode } from './useLayoutDraft';

export function LayoutEditEntry({
  active,
  homeId,
  floor,
  placements,
  overrides,
  onSaved,
}: {
  active: boolean;
  homeId: string;
  floor?: string | undefined;
  placements: PlacementsController;
  overrides: OverrideMap;
  onSaved?: ((model: HomeModel) => void) | undefined;
}) {
  const [started, setStarted] = useState(false);
  const [mode, setMode] = useState<WorkbenchMode>();
  const [geometryDirty, setGeometryDirty] = useState(false);
  const placementEdits = placements.changes();
  const dirty = geometryDirty || placementEdits.length > 0;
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
  return (
    <>
      {active && (
        <div className="layout-edit-entry">
          <SkButton size="compact" disabled={placements.loading} onClick={() => open('edit')}>
            Edit layout
          </SkButton>
          {dirty && (
            <SkButton size="compact" variant="primary" onClick={() => open('review')}>
              Review unsaved changes
            </SkButton>
          )}
        </div>
      )}
      {started && (
        <LayoutWorkbench
          homeId={homeId}
          initialFloor={floor}
          mode={mode}
          onMode={setMode}
          placementEdits={placementEdits}
          beforeItems={placements.before()}
          afterItems={placements.editor.items}
          overrides={overrides}
          onDirty={setGeometryDirty}
          onAccept={(model, items, created) => {
            placements.receive(items, created);
            onSaved?.(model);
          }}
          onRebase={placements.rebase}
          onReject={placements.discard}
        />
      )}
    </>
  );
}
