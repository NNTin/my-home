import { useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { HomeScene } from '../builder/buildHome';
import { cullRooms } from './roomCulling';
import { visibilityRooms } from './roomVisibility';

export function RoomCulling({ scene, active }: { scene: HomeScene; active: boolean }) {
  const rooms = useMemo(() => visibilityRooms(scene), [scene]);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    cullRooms(camera, active ? rooms : undefined);
    return () => cullRooms(camera, undefined);
  }, [camera, rooms, active]);
  return null;
}
