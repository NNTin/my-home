import { DOOR_OPEN_DEGREES } from '@my-home/shared';
import { useCallback, useEffect, useMemo } from 'react';
import type { HomeScene, OpeningDescriptor } from '../builder/buildHome';
import { groupShown, scenePieceDraws } from '../builder/drawList';
import { openingParts } from '../builder/pieces';
import type { Visibility } from '../builder/visibility';
import type { DoorPlace } from '../live/live-doors';
import { useFrameControl } from './frameControl';
import { PartsMesh } from './PartsMesh';
import { replacedPieces } from './replacedPieces';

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

function DoorLeaf({ opening, angle }: { opening: OpeningDescriptor; angle: number }) {
  const parts = useMemo(
    () => openingParts(opening, { ...opening.values, openAmount: angle / DOOR_OPEN_DEGREES }),
    [opening, angle],
  );
  const frame = useFrameControl();
  useEffect(() => frame?.castersChanged(), [frame, parts]);
  return <PartsMesh parts={parts} />;
}

export function useDoorLayer(scene: HomeScene, visibility: Visibility | undefined) {
  const places = useMemo(() => doorPlaces(scene, visibility), [scene, visibility]);
  const openings = useMemo(() => new Map(scene.openings.map((o) => [o.id, o])), [scene]);
  const leaf = useCallback(
    (openingId: string, angle: number) => {
      const opening = openings.get(openingId);
      return opening ? <DoorLeaf opening={opening} angle={angle} /> : null;
    },
    [openings],
  );
  const onLive = useCallback(
    (openingIds: ReadonlySet<string>) => replacedPieces.set(scene, openingIds),
    [scene],
  );
  return { places, leaf, onLive };
}
