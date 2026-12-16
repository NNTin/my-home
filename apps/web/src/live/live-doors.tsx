import { add, leafDirection, scale, type DoorSwing } from '@my-home/shared';
import type { LiveDoor } from '@my-home/shared/live';
import { Html } from '@react-three/drei';
import { useEffect, useMemo, type ReactNode } from 'react';
import { forgetLiveDoor } from '../api/live';
import { useLiveDoors } from '../live-feed/feed';
import { attempt } from '../save';
import { age, useNow } from '../live-feed/seen';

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

export interface DoorPlace {
  center: readonly [number, number, number];
  rotationY: number;
  height: number;
  modelAngle: number;
  shown: boolean;
}

export function LiveDoors({
  homeId,
  places,
  leaf,
  onLive,
}: {
  homeId: string | undefined;
  places: ReadonlyMap<string, DoorPlace>;
  leaf: (openingId: string, angle: number, from: number) => ReactNode;
  onLive: (openingIds: ReadonlySet<string>) => void;
}) {
  const doors = useLiveDoors();
  const now = useNow(doors.length > 0);
  const live = useMemo(
    () => doors.filter(({ openingId }) => places.has(openingId)),
    [doors, places],
  );

  useEffect(() => {
    onLive(new Set(live.map(({ openingId }) => openingId)));
    return () => onLive(new Set());
  }, [onLive, live]);

  return (
    <group>
      {live.map((door) => {
        const place = places.get(door.openingId);
        if (!place) return null;
        return (
          <group
            key={door.openingId}
            position={place.center}
            rotation={[0, place.rotationY, 0]}
            visible={place.shown}
          >
            {leaf(door.openingId, door.angle, place.modelAngle)}
            {place.shown && (
              <Html position={[0, place.height / 2 + 0.2, 0]} center zIndexRange={[5, 3]}>
                <span className="live-last-known live-door" data-opening={door.openingId}>
                  {doorText(door, now)}
                  {homeId !== undefined && (
                    <button
                      type="button"
                      onClick={() => void attempt(() => forgetLiveDoor(homeId, door.openingId))}
                    >
                      Forget
                    </button>
                  )}
                </span>
              </Html>
            )}
          </group>
        );
      })}
    </group>
  );
}
