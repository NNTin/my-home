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
}: Props) {
  return (
    <div className="topbar" role="toolbar" aria-label="Mode and level">
      <div className="topbar-row">
        <span className="hud-mode">Orbit</span>
        {/* Walk is the primary (ドン) compact button (docs/design/hud.md §4.1). */}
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
