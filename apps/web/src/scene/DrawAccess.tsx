import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { useFrameControl } from './frameControl';
import type { ShotAccess } from './useModelShot';

export function DrawAccess({ drawRef, shot, onShot }: ShotAccess) {
  const get = useThree((s) => s.get);
  const frame = useFrameControl();
  useEffect(() => {
    drawRef.current = frame && { state: get, frame };
    return () => {
      drawRef.current = undefined;
    };
  }, [get, frame, drawRef]);
  useEffect(() => {
    if (shot !== undefined) onShot(shot);
  }, [shot, onShot]);
  return null;
}
