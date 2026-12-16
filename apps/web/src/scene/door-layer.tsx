import { DOOR_OPEN_DEGREES } from '@my-home/shared';
import type { LiveDoor } from '@my-home/shared/live';
import { Html } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import { forgetLiveDoor } from '../api/live';
import type { HomeScene, OpeningDescriptor } from '../builder/buildHome';
import { openingParts } from '../builder/pieces';
import { groupShown, scenePieceDraws } from '../builder/drawList';
import type { Visibility } from '../builder/visibility';
import { useNow } from '../live/last-known';
import { doorText } from '../live/live-doors';
import { useLiveDoors } from '../live-feed/feed';
import { chunkLoaded } from '../published/states';
import { attempt } from '../save';
import { useFrameControl } from './frameControl';
import { PartsMesh } from './PartsMesh';
import { replacedPieces } from './replacedPieces';
import '../live/live.css';

chunkLoaded('door-layer');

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

export const modelAngle = (opening: Pick<OpeningDescriptor, 'values'>): number => {
  const amount = opening.values.openAmount;
  return (typeof amount === 'number' ? amount : 1) * DOOR_OPEN_DEGREES;
};

const stepped = (angle: number) => Math.round(angle / STEP_DEGREES) * STEP_DEGREES;

function DoorLeaf({
  opening,
  door,
  angle,
  shown,
  homeId,
  now,
}: {
  opening: OpeningDescriptor;
  door: LiveDoor;
  angle: number;
  shown: boolean;
  homeId: string | undefined;
  now: number;
}) {
  const parts = useMemo(
    () => openingParts(opening, { ...opening.values, openAmount: angle / DOOR_OPEN_DEGREES }),
    [opening, angle],
  );
  return (
    <group position={opening.center} rotation={[0, opening.rotationY, 0]} visible={shown}>
      <PartsMesh parts={parts} />
      {shown && (
        <Html position={[0, opening.size[1] / 2 + 0.2, 0]} center zIndexRange={[5, 3]}>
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
}

export function LiveDoors({
  homeId,
  scene,
  visibility,
}: {
  homeId: string | undefined;
  scene: HomeScene;
  visibility?: Visibility | undefined;
}) {
  const doors = useLiveDoors();
  const now = useNow(doors.length > 0);
  const invalidate = useThree((s) => s.invalidate);
  const frame = useFrameControl();
  const openings = useMemo(
    () => new Map(scene.openings.filter((o) => o.swing).map((o) => [o.id, o])),
    [scene],
  );
  const groups = useMemo(
    () => new Map(scenePieceDraws(scene).map((p) => [p.id, p.group])),
    [scene],
  );
  const live = useMemo(
    () => doors.filter(({ openingId }) => openings.has(openingId)),
    [doors, openings],
  );
  const turns = useRef(new Map<string, Turning>());
  const [angles, setAngles] = useState<ReadonlyMap<string, number>>(new Map());

  useEffect(() => {
    replacedPieces.set(scene, new Set(live.map(({ openingId }) => openingId)));
    return () => replacedPieces.set(scene, new Set());
  }, [scene, live]);

  useEffect(() => {
    const at = performance.now();
    const next = new Map<string, Turning>();
    for (const { openingId, angle } of live) {
      const before = turns.current.get(openingId);
      const opening = openings.get(openingId);
      const from = before ? angleAt(before, at) : opening ? modelAngle(opening) : angle;
      next.set(openingId, before?.to === angle ? before : { from, to: angle, start: at });
    }
    turns.current = next;
    invalidate();
  }, [live, openings, invalidate]);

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

  useEffect(() => frame?.castersChanged(), [frame, angles]);

  return (
    <group>
      {live.map((door) => {
        const opening = openings.get(door.openingId);
        const group = groups.get(door.openingId);
        if (!opening || !group) return null;
        return (
          <DoorLeaf
            key={door.openingId}
            opening={opening}
            door={door}
            angle={angles.get(door.openingId) ?? modelAngle(opening)}
            shown={!visibility || groupShown(group, scene, visibility)}
            homeId={homeId}
            now={now}
          />
        );
      })}
    </group>
  );
}
