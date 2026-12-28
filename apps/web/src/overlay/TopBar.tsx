import type { HomeScene } from '../builder/buildHome';
import type { Visibility } from '../builder/visibility';
import { HudIcon } from '../hud/HudIcon';
import { SkButton } from '../hud/SkButton';
import { LevelControl } from './LevelControl';

interface Props {
  scene: HomeScene;
  visibility: Visibility;
  onChange(visibility: Visibility): void;
  onWalk(): void;
  levelOpen: boolean;
  onLevelToggle(): void;
  onLevelDismiss(): void;
  tone: 'dark' | 'light';
  inert?: boolean;
}

export function TopBar({
  scene,
  visibility,
  onChange,
  onWalk,
  levelOpen,
  onLevelToggle,
  onLevelDismiss,
  tone,
  inert,
}: Props) {
  return (
    <div className="topbar" role="toolbar" aria-label="Mode and level" inert={inert}>
      <div className="topbar-row">
        <span className="hud-mode">Orbit</span>
        <SkButton
          className="hud-walk"
          size="compact"
          appearance="clear"
          tone={tone}
          aria-label="Walk and take photos"
          onClick={onWalk}
        >
          <HudIcon name="walk" /> Walk
        </SkButton>
      </div>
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
  );
}
