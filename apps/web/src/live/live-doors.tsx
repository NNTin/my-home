import { add, leafDirection, scale, type DoorSwing } from '@my-home/shared';
import type { LiveDoor } from '@my-home/shared/live';
import { Html } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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

export const DOOR_EASE_MS = 300;
const STEP_DEGREES = 0.5;

export interface Turning {
  from: number;
  to: number;
  start: number;
}

export function angleAt({ from, to, start }: Turning, now: number): number {
  const t = Math.min(1, Math.max(0, (now - start) / DOOR_EASE_MS));
  return from + (to - from) * (1 - (1 - t) ** 3);
}

const stepped = (angle: number) => Math.round(angle / STEP_DEGREES) * STEP_DEGREES;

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
  leaf: (openingId: string, angle: number) => ReactNode;
  onLive: (openingIds: ReadonlySet<string>) => void;
}) {
  const doors = useLiveDoors();
  const now = useNow(doors.length > 0);
  const invalidate = useThree((s) => s.invalidate);
  const live = useMemo(
    () => doors.filter(({ openingId }) => places.has(openingId)),
    [doors, places],
  );
  const turns = useRef(new Map<string, Turning>());
  const [angles, setAngles] = useState<ReadonlyMap<string, number>>(new Map());

  useEffect(() => {
    onLive(new Set(live.map(({ openingId }) => openingId)));
    return () => onLive(new Set());
  }, [onLive, live]);

  useEffect(() => {
    const at = performance.now();
    const next = new Map<string, Turning>();
    for (const { openingId, angle } of live) {
      const before = turns.current.get(openingId);
      const from = before ? angleAt(before, at) : (places.get(openingId)?.modelAngle ?? angle);
      next.set(openingId, before?.to === angle ? before : { from, to: angle, start: at });
    }
    turns.current = next;
    invalidate();
  }, [live, places, invalidate]);

  useFrame(() => {
    const at = performance.now();
    let moving = false;
    let changed = angles.size !== turns.current.size;
    const next = new Map<string, number>();
    for (const [openingId, turn] of turns.current) {
      const angle = stepped(angleAt(turn, at));
      next.set(openingId, angle);
      if (angles.get(openingId) !== angle) changed = true;
      if (at - turn.start < DOOR_EASE_MS) moving = true;
    }
    if (changed) setAngles(next);
    if (moving) invalidate();
  });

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
            {leaf(door.openingId, angles.get(door.openingId) ?? place.modelAngle)}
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
