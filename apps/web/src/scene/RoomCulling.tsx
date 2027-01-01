import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import type { HomeScene } from '../builder/buildHome';
import { inScope } from '../scope/scope';
import { cullRooms } from './roomCulling';

export function RoomCulling({ scene, active }: { scene: HomeScene; active: boolean }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    if (!active) return undefined;
    return inScope(async (scope) => {
      const { roomDraw, sightOf } = await import('./roomSight');
      if (scope.ended) return;
      cullRooms(roomDraw(sightOf(scene), camera));
      scope.onEnd(() => cullRooms(undefined));
    });
  }, [camera, scene, active]);
  return null;
}
