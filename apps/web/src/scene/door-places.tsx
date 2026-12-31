import { DOOR_OPEN_DEGREES, rotate } from '@my-home/shared';
import { useFrame } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { Group } from 'three';
import type { HomeScene, OpeningDescriptor } from '../builder/buildHome';
import { groupShown, scenePieceDraws } from '../builder/drawList';
import { openingParts } from '../builder/pieces';
import type { Part } from '../catalog/types';
import type { Visibility } from '../builder/visibility';
import type { DoorPlace } from '../live/live-doors';
import { useFrameControl } from './frameControl';
import { PartsMesh } from './PartsMesh';
import { replacedPieces } from './replacedPieces';
import { useFrameRequest } from '../graphics/frameRequests';

export const modelAngle = (opening: Pick<OpeningDescriptor, 'values'>): number => {
  const amount = opening.values.openAmount;
  return (typeof amount === 'number' ? amount : 1) * DOOR_OPEN_DEGREES;
};

export function doorPlaces(
  scene: HomeScene,
  visibility: Visibility | undefined,
): Map<string, DoorPlace> {
  const groups = new Map(scenePieceDraws(scene).map((p) => [p.id, p.group]));
  return new Map(
    scene.openings.flatMap((o): [string, DoorPlace][] => {
      const group = groups.get(o.id);
      if (!o.swing || !group) return [];
      const shown = !visibility || groupShown(group, scene, visibility);
      const place = { center: o.center, rotationY: o.rotationY, height: o.size[1] };
      return [[o.id, { ...place, modelAngle: modelAngle(o), shown }]];
    }),
  );
}

export const DOOR_EASE_MS = 300;

export interface Turning {
  from: number;
  to: number;
  start: number;
}

export function angleAt({ from, to, start }: Turning, now: number): number {
  const t = Math.min(1, Math.max(0, (now - start) / DOOR_EASE_MS));
  return from + (to - from) * (1 - (1 - t) ** 3);
}

export interface LeafRig {
  still: Part[];
  moving: Part[];
  hinge: readonly [number, number];
  quarter: number;
}

const SAME = 1e-9;

const same = (a: Part, b: Part) =>
  Math.abs(a.rotationY - b.rotationY) <= SAME &&
  a.center.every((value, k) => Math.abs(value - (b.center[k] ?? Infinity)) <= SAME);

function hingeOf(closed: Part, open: Part, quarter: number): readonly [number, number] {
  const [rx, rz] = rotate([closed.center[0], closed.center[2]], quarter);
  const dx = open.center[0] - rx;
  const dz = open.center[2] - rz;
  const c = 1 - Math.cos(quarter);
  const s = Math.sin(quarter);
  const det = c * c + s * s;
  return [(c * dx + s * dz) / det, (c * dz - s * dx) / det];
}

export function leafRig(opening: OpeningDescriptor): LeafRig {
  const closed = openingParts(opening, { ...opening.values, openAmount: 0 });
  const open = openingParts(opening, { ...opening.values, openAmount: 1 });
  const turned = closed.flatMap((part, k) => {
    const other = open[k];
    return other && !same(part, other) ? [[part, other] as const] : [];
  });
  const [first] = turned;
  if (!first || open.length !== closed.length)
    return { still: closed, moving: [], hinge: [0, 0], quarter: 0 };
  const quarter = first[1].rotationY - first[0].rotationY;
  const hinge = hingeOf(first[0], first[1], quarter);
  const moving = new Set(turned.map(([part]) => part));
  return {
    still: closed.filter((part) => !moving.has(part)),
    moving: [...moving].map((part) => ({
      ...part,
      center: [part.center[0] - hinge[0], part.center[1], part.center[2] - hinge[1]],
    })),
    hinge,
    quarter,
  };
}

function DoorLeaf({
  opening,
  angle,
  from,
}: {
  opening: OpeningDescriptor;
  angle: number;
  from: number;
}) {
  const rig = useMemo(() => leafRig(opening), [opening]);
  const frame = useFrameControl();
  const invalidate = useFrameRequest('door-places');
  const leaf = useRef<Group>(null);
  const turn = useRef<Turning>({ from, to: from, start: -Infinity });
  const moving = useRef(false);
  const turned = (at: number) => (rig.quarter * at) / DOOR_OPEN_DEGREES;
  useEffect(() => frame?.castersChanged(), [frame, rig]);
  useEffect(() => {
    const at = performance.now();
    turn.current = { from: angleAt(turn.current, at), to: angle, start: at };
    invalidate();
  }, [angle, invalidate]);
  useFrame(() => {
    const at = performance.now();
    if (leaf.current) leaf.current.rotation.y = turned(angleAt(turn.current, at));
    if (at - turn.current.start < DOOR_EASE_MS) {
      moving.current = true;
      invalidate();
    } else if (moving.current) {
      moving.current = false;
      frame?.castersChanged();
    }
  });
  return (
    <>
      <PartsMesh parts={rig.still} />
      <group ref={leaf} position={[rig.hinge[0], 0, rig.hinge[1]]} rotation={[0, turned(from), 0]}>
        <PartsMesh parts={rig.moving} />
      </group>
    </>
  );
}

export function useDoorLayer(scene: HomeScene, visibility: Visibility | undefined) {
  const places = useMemo(() => doorPlaces(scene, visibility), [scene, visibility]);
  const openings = useMemo(() => new Map(scene.openings.map((o) => [o.id, o])), [scene]);
  const leaf = useCallback(
    (openingId: string, angle: number, from: number) => {
      const opening = openings.get(openingId);
      return opening ? <DoorLeaf opening={opening} angle={angle} from={from} /> : null;
    },
    [openings],
  );
  const onLive = useCallback(
    (openingIds: ReadonlySet<string>) => replacedPieces.set(scene, openingIds),
    [scene],
  );
  return { places, leaf, onLive };
}
