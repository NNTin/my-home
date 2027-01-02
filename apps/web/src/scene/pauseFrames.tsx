import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { useArCovers } from './arCovers';

export function PauseFrames({ paused }: { paused: boolean }) {
  const get = useThree((state) => state.get);
  const held = useArCovers() || paused;
  useEffect(() => {
    if (!held) return;
    const { frameloop, setFrameloop } = get();
    setFrameloop('never');
    return () => {
      setFrameloop(frameloop);
      get().invalidate();
    };
  }, [held, get]);
  return null;
}
