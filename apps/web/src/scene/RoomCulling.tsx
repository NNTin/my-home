import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import type { HomeScene } from '../builder/buildHome';
import { inScope } from '../scope/scope';
import { drawFarBy } from '../graphics/farDetail';

export function RoomCulling({ scene, active }: { scene: HomeScene; active: boolean }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    if (!active) return undefined;
    return inScope(async (scope) => {
      const { roomDraw, sightOf } = await import('./roomSight');
      if (scope.ended) return;
      drawFarBy(roomDraw(sightOf(scene), camera));
      scope.onEnd(() => drawFarBy(undefined));
    });
  }, [camera, scene, active]);
  return null;
}
