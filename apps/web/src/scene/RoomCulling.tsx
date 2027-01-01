import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import type { HomeScene } from '../builder/buildHome';
import { inScope } from '../scope/scope';
import { drawFarBy } from '../graphics/farDetail';
import { seeRoomsBy } from '../lighting/lamps';

export function RoomCulling({ scene, active }: { scene: HomeScene; active: boolean }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    if (!active) return undefined;
    return inScope(async (scope) => {
      const { roomDraw, sightOf } = await import('./roomSight');
      if (scope.ended) return;
      const sight = roomDraw(sightOf(scene), camera);
      drawFarBy(sight);
      seeRoomsBy(() => sight.seen());
      scope.onEnd(() => {
        drawFarBy(undefined);
        seeRoomsBy(undefined);
      });
    });
  }, [camera, scene, active]);
  return null;
}
