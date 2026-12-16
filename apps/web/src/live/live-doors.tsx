import { add, leafDirection, scale, type DoorSwing } from '@my-home/shared';
import type { LiveDoor } from '@my-home/shared/live';
import { useLiveDoors } from '../live-feed/feed';
import { age, useNow } from './last-known';

export function doorText(
  { angle, observedAt }: Pick<LiveDoor, 'angle' | 'observedAt'>,
  now: number,
) {
  const open = Math.round(angle);
  return `${open === 0 ? 'Closed' : `Open ${open}°`}, seen ${age(observedAt, now)}`;
}

export function MapDoors({
  levelId,
  swings,
  metre,
}: {
  levelId: string;
  swings: readonly DoorSwing[];
  metre: number;
}) {
  const doors = useLiveDoors();
  const now = useNow(doors.length > 0);
  return doors.flatMap((door) => {
    const swing = swings.find((s) => s.openingId === door.openingId && s.levelId === levelId);
    if (!swing) return [];
    const [px, pz] = swing.pivot;
    const [ex, ez] = add(swing.pivot, scale(leafDirection(swing, door.angle), swing.width));
    return [
      <line
        key={door.openingId}
        className="map-live-door"
        data-opening={door.openingId}
        data-angle={door.angle.toFixed(1)}
        x1={px}
        y1={pz}
        x2={ex}
        y2={ez}
        strokeWidth={1.5 * metre}
      >
        <title>{doorText(door, now)}</title>
      </line>,
    ];
  });
}

export function LiveDoorList() {
  const doors = useLiveDoors();
  const now = useNow(doors.length > 0);
  if (doors.length === 0) return null;
  return (
    <ul className="live-roster" data-testid="live-doors" aria-label="Doors as last seen">
      {doors.map((door) => (
        <li key={door.openingId} data-opening={door.openingId} data-angle={door.angle.toFixed(1)}>
          {doorText(door, now)}
        </li>
      ))}
    </ul>
  );
}
