import { SkButton } from '../hud/SkButton';

export const NUDGE_DISTANCE = 0.1;
export const NUDGE_ANGLE = (5 * Math.PI) / 180;

interface Props {
  onNudge(forward: number, right: number): void;
  onLook(dYaw: number, dPitch: number): void;
}

export function Nudges({ onNudge, onLook }: Props) {
  return (
    <div className="nudges" role="group" aria-label="Adjust the pose">
      <SkButton
        size="compact"
        variant="secondary"
        onClick={() => onLook(NUDGE_ANGLE, 0)}
        aria-label="Turn left"
      >
        ⟲
      </SkButton>
      <SkButton
        size="compact"
        variant="secondary"
        onClick={() => onNudge(NUDGE_DISTANCE, 0)}
        aria-label="Forward"
      >
        ↑
      </SkButton>
      <SkButton
        size="compact"
        variant="secondary"
        onClick={() => onLook(-NUDGE_ANGLE, 0)}
        aria-label="Turn right"
      >
        ⟳
      </SkButton>
      <SkButton
        size="compact"
        variant="secondary"
        onClick={() => onLook(0, NUDGE_ANGLE)}
        aria-label="Look up"
      >
        ⤒
      </SkButton>
      <SkButton
        size="compact"
        variant="secondary"
        onClick={() => onNudge(0, -NUDGE_DISTANCE)}
        aria-label="Left"
      >
        ←
      </SkButton>
      <SkButton
        size="compact"
        variant="secondary"
        onClick={() => onNudge(-NUDGE_DISTANCE, 0)}
        aria-label="Back"
      >
        ↓
      </SkButton>
      <SkButton
        size="compact"
        variant="secondary"
        onClick={() => onNudge(0, NUDGE_DISTANCE)}
        aria-label="Right"
      >
        →
      </SkButton>
      <SkButton
        size="compact"
        variant="secondary"
        onClick={() => onLook(0, -NUDGE_ANGLE)}
        aria-label="Look down"
      >
        ⤓
      </SkButton>
    </div>
  );
}
