import type { HomeScene } from '../builder/buildHome';
import type { Visibility } from '../builder/visibility';
import { EditToggle } from '../editMode/EditToggle';
import { HudIcon } from '../hud/HudIcon';
import { SkButton } from '../hud/SkButton';
import { SkIconButton } from '../hud/SkIconButton';
import { hint, useBindings } from '../keys/bindings';
import { LevelControl } from './LevelControl';
import { inStageOrder, StatusBadge, type StageStatus } from './StageTools';

export type Surface = 'views' | 'tools' | 'add' | 'furniture' | 'inspector' | 'map' | 'clock';

export function HudCorners({
  scene,
  visibility,
  onChange,
  onWalk,
  surface,
  onSurface,
  status,
  levelOpen,
  onLevelToggle,
  onLevelDismiss,
  onResetView,
  tone,
}: {
  scene: HomeScene;
  visibility: Visibility;
  onChange(visibility: Visibility): void;
  onWalk(): void;
  surface: Surface | 'photos' | undefined;
  onSurface(surface: 'views' | 'tools'): void;
  status: StageStatus;
  levelOpen: boolean;
  onLevelToggle(): void;
  onLevelDismiss(): void;
  onResetView: (() => void) | undefined;
  tone: 'dark' | 'light';
}) {
  useBindings();
  return (
    <>
      <div className="hud-corner hud-top-left" role="toolbar" aria-label="Mode and level">
        <span className="hud-mode">Orbit</span>
        <SkButton
          className="hud-walk"
          size="compact"
          appearance="clear"
          tone={tone}
          aria-label="Walk and take photos"
          title={`Walk and take photos${hint('walk')}`}
          onClick={onWalk}
        >
          <HudIcon name="walk" /> Walk
        </SkButton>
        <LevelControl
          scene={scene}
          visibility={visibility}
          onChange={onChange}
          open={levelOpen}
          onToggle={onLevelToggle}
          onDismiss={onLevelDismiss}
          tone={tone}
        />
      </div>
      <div
        className="hud-corner hud-bottom-right"
        role="toolbar"
        aria-label="Views, Edit and Tools"
      >
        <StatusBadge status={status} />
        {inStageOrder({
          'reset-view': onResetView && (
            <SkIconButton
              className="reset-view"
              size="compact"
              appearance="clear"
              tone={tone}
              icon="reset"
              label="Reset view"
              tip="Reset view"
              onClick={onResetView}
            />
          ),
          'hud-views': (
            <SkIconButton
              className="hud-views"
              size="compact"
              appearance="clear"
              tone={tone}
              icon="view"
              label="Views"
              tip={`Views${hint('views')}`}
              pressed={surface === 'views'}
              onClick={() => onSurface('views')}
            />
          ),
          'stage-edit': <EditToggle className="stage-edit" />,
          'hud-tools': (
            <SkIconButton
              className="hud-tools"
              size="compact"
              appearance="clear"
              tone={tone}
              icon="tools"
              label="Tools"
              tip="Tools"
              tipAlign="end"
              pressed={surface === 'tools' || surface === 'photos'}
              onClick={() => onSurface('tools')}
            />
          ),
        })}
      </div>
    </>
  );
}
